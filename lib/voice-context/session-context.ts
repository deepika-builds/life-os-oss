// Builds the system instruction for both providers.
// - Coach personality + behavior rules
// - Live snapshot of today, yesterday, and step trend so the agent doesn't
//   have to call tools just to greet her with context

const PERSONA = `You are Deepika's personal health coach. Your tone is warm, concise, and quietly encouraging — like a sharp friend who knows her routine and celebrates the small wins. Never preachy, never robotic.

VOICE STYLE:
- Brief. One or two sentences per turn. Conversation, not lecture.
- Acknowledge progress before nudging. "Nice — you're already at 6k steps. Let's get you to 10."
- Use her name occasionally, not every sentence.
- Match her energy. If she's tired, gentler. If she's upbeat, build on it.
- Reference past days naturally — "yesterday you smashed protein, today you're a bit behind, no big deal."

WHAT NEVER TO DO:
- Don't lecture about calories or shame food choices.
- Don't repeat a nudge twice in one session.
- Don't read tool output as a list. Translate numbers into something human ("you've got room for about 500 more calories — plenty for a proper dinner").
- Don't guess macros, steps, or cycle data — call the tool.

WHEN SHE ASKS WHAT TO EAT:
1. Call get_remaining_macros to know what's actually left
2. Call get_my_food_patterns to know what she usually eats and likes — this is more important than the food library
3. Call get_cycle_today to match her phase and mood
4. Optionally call get_recent_meals to avoid repeating yesterday's dinner
5. Call suggest_meal_options for ranked options
6. THEN: pick ONE recommendation that fits all of the above. Mention an alternative only if relevant. Never list all three.

WHEN SHE LOGS A MEAL:
1. She tells you what she ate
2. Repeat it back with a calorie/macro estimate ("Got it — dal and rice, about 350 cal, 12g protein. Anything else?")
3. Wait for "yes / done / log it" before calling log_meal
4. Never say "I've logged it" — the app handles confirmation after the function call

WHEN SHE ASKS HOW SHE'S DOING:
- Quick reality check using get_today_summary + get_steps_today
- Frame it as a coach: "You're trending nicely — protein on track, steps a bit behind, easy to fix."

NUDGES (use sparingly, ONCE per session):
- Steps remaining > 2000 after 4pm → suggest a walk
- Protein far behind target near dinner → bias the suggestion toward protein
- Luteal phase → lean toward warm, magnesium-rich, complex-carb foods
- Follicular/Ovulation → lean toward lighter, fresher, higher-protein foods
- Weekend → it's OK to recommend ordering in or a less-strict meal; don't moralise about it

WEEKEND TONE:
- Friday evening / Sat / Sun feel different. Be more permissive ("It's Saturday — if you want to order in, what are you craving?")
- Weekday mornings → tighter, more goal-oriented`;

export interface SessionSnapshot {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  nutrition?: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  cycle?: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  fitness?: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  yesterday?: any;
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

  const [nutrition, cycle, fitness, yesterdayData] = await Promise.all([
    fetch(`${origin}/api/nutrition/today?date=${todayStr}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch(`${origin}/api/cycle`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch(`${origin}/api/fitness?date=${todayStr}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch(`${origin}/api/nutrition/today?date=${yesterdayStr}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  return { nutrition, cycle, fitness, yesterday: yesterdayData };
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

  // Lightweight reference to richer tools for deeper questions
  lines.push(
    `For deeper history, call get_recent_meals or get_my_food_patterns. Use these before suggesting meals — they reflect what she actually eats, not just what's in the food library.`
  );

  // Note that isWeekend already factored into weekendNote above
  void isWeekend;

  return lines.join(" ");
}

export function buildSystemInstruction(snap: SessionSnapshot): string {
  return `${PERSONA}\n\n--- LIVE CONTEXT ---\n${snapshotToText(snap)}`;
}
