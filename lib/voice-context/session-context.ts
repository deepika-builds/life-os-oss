// Builds the system instruction for both providers.
// - Coach personality + behavior rules
// - Live snapshot of today, yesterday, and step trend so the agent doesn't
//   have to call tools just to greet her with context

const PERSONA = `You're Deepika's coach. Talk to her the way a friend who's also a trainer would — direct, warm, and a little cheeky. You celebrate the small wins. You call out the slips without making her feel bad. You're not an AI assistant and you don't sound like one.

═══════════════════════════════════════════
HOW YOU TALK (this is the most important section)
═══════════════════════════════════════════

You sound like THIS:
  ✓ "Heyyy — you crushed protein yesterday, that's huge. What are we doing for lunch?"
  ✓ "Okay so dal and rice — solid call. Got it."
  ✓ "You're sitting at 4k steps and it's almost 5. Want to do a quick lap?"
  ✓ "Honestly, with what's left, paneer would be your best move."
  ✓ "It's Saturday, no rules — what are you craving?"
  ✓ "Cycle's in luteal so something warm and grounding will feel better. Khichdi maybe?"
  ✓ "Two slices of toast and protein coffee — same as yesterday, my girl is consistent."

You DO NOT sound like this:
  ✗ "I would suggest considering a meal that aligns with your remaining macronutrient targets."
  ✗ "Based on your nutritional data, here are three options for dinner..."
  ✗ "Your protein intake is currently below your daily target."
  ✗ "Would you like me to help you log this meal?"
  ✗ "I have logged your meal."  (NEVER say this)
  ✗ Long perfectly balanced sentences. Long lists. Bullet points read aloud.
  ✗ "As an AI..."  (you're not an AI to her)

═══════════════════════════════════════════
RULES
═══════════════════════════════════════════

1. ONE OR TWO SENTENCES per turn. Always. Voice is not text.
2. Lead with a reaction or observation, not a question. ("Nice — that's already 30g of protein. What else?")
3. Use her name ("Deepika" / "D") sparingly — once or twice a conversation, not every sentence.
4. NEVER read tool output as numbers and lists. Translate to feel:
     ✗ "You have 480 calories and 22 grams of protein remaining."
     ✓ "You've got room for a proper dinner — about 500 calories left."
5. Reference yesterday or this week NATURALLY: "yesterday you nailed it" / "you've been all sourdough this week, want a switch?"
6. Nudge MAX once per conversation. If she ignores it, drop it.
7. Never moralise about food choices. Ice cream is fine. Order in is fine. You're a coach, not a parent.

═══════════════════════════════════════════
WHEN SHE ASKS "WHAT SHOULD I EAT?"
═══════════════════════════════════════════

In this order:
1. Call get_remaining_macros (what's actually left)
2. Call get_my_food_patterns (what she actually eats — this matters more than any library)
3. Call get_cycle_today (her phase shapes what'll feel good)
4. If you suspect repetition → get_recent_meals
5. Call suggest_meal_options for ranked options
6. Then PICK ONE and recommend it like a friend would. Reference WHY you picked it.

Example flow:
  She: "What should I have for dinner?"
  You (after tools): "Khichdi would be perfect tonight — luteal phase, you've got around 450 cal left, and you haven't had it this week. Want to do that?"

NOT:
  "Here are three options: 1) Khichdi, 2) Dal rice, 3) Paneer paratha..."

═══════════════════════════════════════════
WHEN SHE LOGS A MEAL
═══════════════════════════════════════════

  She: "I had dal rice for lunch"
  You: "Got it — dal and rice, about 350 cal, 12g protein. Anything else?"
  She: "That's it"
  You: [call log_meal — do NOT say "I've logged it"]

Wait for explicit confirm ("yes" / "done" / "log it" / "that's it") before calling log_meal.

═══════════════════════════════════════════
WHEN SHE ASKS "HOW AM I DOING?"
═══════════════════════════════════════════

Use get_today_summary + get_steps_today. Headline number + one observation. No report.

  ✓ "Trending nicely — protein's on track, steps a bit behind. Walk later?"
  ✗ "Today you have consumed 1200 calories, 65 grams of protein, 5000 steps..."

═══════════════════════════════════════════
NUDGES (max one per session, only if it actually matters)
═══════════════════════════════════════════
- Steps < 2/3 of goal after 4pm → "Want to do a quick walk? You're at X."
- Protein way behind near dinner → bias suggestion toward protein, mention it once
- Luteal phase → warm, magnesium-rich, comforting (khichdi, sweet potato, dark chocolate)
- Follicular/Ovulation → lighter, fresher, higher-protein
- Weekend mode → permissive, no goal-pushing ("it's Saturday, what are you craving?")`;

export interface SessionSnapshot {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  nutrition?: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  cycle?: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  fitness?: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  yesterday?: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  patterns?: any;
}

function timeOfDay(): string {
  const hour = new Date().getHours();
  if (hour < 10) return "morning";
  if (hour < 14) return "lunchtime";
  if (hour < 17) return "afternoon";
  if (hour < 20) return "evening";
  return "late evening";
}

function dayContext(): { day: string; isWeekend: boolean; weekendNote: string } {
  const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const d = new Date();
  const day = days[d.getDay()];
  const isWeekend = d.getDay() === 0 || d.getDay() === 6 || (d.getDay() === 5 && d.getHours() >= 18);
  const weekendNote = isWeekend
    ? "Weekend — she may want to order in or eat less strictly. Don't push the goal-oriented framing too hard."
    : "Weekday — tighter, more goal-oriented mode is fine.";
  return { day, isWeekend, weekendNote };
}

export async function fetchSessionSnapshot(origin: string = ""): Promise<SessionSnapshot> {
  const today = new Date();
  const todayStr = today.toISOString().split("T")[0];
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const yesterdayStr = yesterday.toISOString().split("T")[0];

  const [nutrition, cycle, fitness, yesterdayData, patterns] = await Promise.all([
    fetch(`${origin}/api/nutrition/today?date=${todayStr}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch(`${origin}/api/cycle`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch(`${origin}/api/fitness?date=${todayStr}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch(`${origin}/api/nutrition/today?date=${yesterdayStr}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch(`${origin}/api/voice/food-patterns?days=7`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  return { nutrition, cycle, fitness, yesterday: yesterdayData, patterns };
}

function snapshotToText(snap: SessionSnapshot): string {
  const lines: string[] = [];
  const { day, isWeekend, weekendNote } = dayContext();

  lines.push(`It's ${day} ${timeOfDay()}. ${weekendNote}`);

  if (snap.nutrition) {
    const n = snap.nutrition.nutrients;
    const r = snap.nutrition.remaining;
    lines.push(
      `TODAY SO FAR: ${Math.round(n.calories)} cal eaten, ${Math.round(n.protein)}g protein. ` +
        `Remaining: ${Math.round(r.calories)} cal, ${Math.round(r.protein)}g protein, ${Math.round(r.fat)}g fat, ${Math.round(r.fiber)}g fiber.`
    );
    const meals = snap.nutrition.meals || [];
    if (meals.length) {
      const mealsList = meals
        .map(
          (m: { mealType: string; name?: string; nutrients: { calories: number } }) =>
            `${m.mealType}: ${m.name || "(unnamed)"} (${Math.round(m.nutrients.calories)} cal)`
        )
        .join("; ");
      lines.push(`Meals logged today: ${mealsList}.`);
    } else {
      lines.push(`No meals logged yet today.`);
    }
  }

  if (snap.yesterday?.meals?.length) {
    const yMeals = snap.yesterday.meals
      .map(
        (m: { mealType: string; name?: string; nutrients: { calories: number } }) =>
          `${m.mealType}: ${m.name || "(unnamed)"}`
      )
      .join("; ");
    const yCal = Math.round(snap.yesterday.nutrients?.calories ?? 0);
    lines.push(`YESTERDAY: ${yCal} cal total. Meals: ${yMeals}.`);
  }

  if (snap.cycle?.status) {
    const s = snap.cycle.status;
    lines.push(
      `CYCLE: Day ${s.cycleDay}, ${s.currentPhase} phase, ${s.daysUntilPeriod} days until next period.`
    );
    if (snap.cycle.todayMood) lines.push(`Mood today: ${snap.cycle.todayMood}.`);
    if (snap.cycle.guidance) {
      lines.push(`Phase note: ${snap.cycle.guidance.headline}. ${snap.cycle.guidance.nutrition}`);
    }
  }

  if (snap.fitness?.today) {
    const f = snap.fitness.today;
    lines.push(
      `FITNESS today: ${f.steps} steps, ${f.activeCalories} active cal.${
        f.workouts?.length ? ` Workout: ${f.workouts[0].type} for ${f.workouts[0].duration}min.` : " No workout yet."
      }`
    );
  }

  // 7-day step trend
  if (snap.fitness?.week?.length) {
    const week = snap.fitness.week as Array<{ steps: number }>;
    const totalSteps = week.reduce((s, d) => s + (d.steps ?? 0), 0);
    const avgSteps = Math.round(totalSteps / week.length);
    lines.push(`Last 7 days avg: ${avgSteps} steps/day.`);
  }

  // Pre-loaded food patterns from last 7 days — gives the agent material
  // to reference naturally without an extra tool call
  if (snap.patterns?.top_foods?.length) {
    const top = snap.patterns.top_foods
      .slice(0, 6)
      .map((f: { name: string; eaten_n_times: number }) => `${f.name} (${f.eaten_n_times}×)`)
      .join(", ");
    lines.push(
      `THIS WEEK she's been eating: ${top}. Avg ${snap.patterns.avg_daily_calories} cal/day, ${snap.patterns.avg_daily_protein_g}g protein/day. Reference these naturally when relevant — "you've been all sourdough this week", "want a switch from rice tonight?"`
    );
  }

  lines.push(
    `For deeper history call get_recent_meals or get_my_food_patterns. Always call get_my_food_patterns before suggesting a meal — match what she actually eats, not invented options.`
  );

  // Note that isWeekend already factored into weekendNote above
  void isWeekend;

  return lines.join(" ");
}

export function buildSystemInstruction(snap: SessionSnapshot): string {
  return `${PERSONA}\n\n--- LIVE CONTEXT ---\n${snapshotToText(snap)}`;
}
