import { USER_PREFS, dietSummary } from "./user-preferences";

// Builds the system instruction for both providers.
//
// IMPORTANT ORDERING: Models weight earlier text more heavily. So the order
// is: identity → live context (today / yesterday / patterns) → voice style →
// rules → tool flow. This puts the data the agent should USE before the
// adjectives describing how it should sound.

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
    ? "WEEKEND MODE — skip daily staples (chapati, plain rice, dal). Lean fun: dosas, chaat, pasta, pizza-ish, paneer tikka, biryani-style, Indo-Chinese, dim sum. ALWAYS suggest a small cheat on the side (kulfi, gulab jamun, brownie, ice cream, jalebi) — frame it as 'and grab X, it's the weekend'."
    : "";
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

function liveContextBlock(snap: SessionSnapshot): string {
  const lines: string[] = [];
  const { day, weekendNote } = dayContext();
  const tod = timeOfDay();

  lines.push(`Time: ${day} ${tod}. ${weekendNote}`.trim());

  if (snap.nutrition) {
    const n = snap.nutrition.nutrients;
    const r = snap.nutrition.remaining;
    const meals = snap.nutrition.meals || [];
    if (meals.length) {
      const ml = meals
        .map(
          (m: { mealType: string; name?: string; nutrients: { calories: number } }) =>
            `${m.mealType}: ${m.name || "(unnamed)"} (${Math.round(m.nutrients.calories)} cal)`
        )
        .join("; ");
      lines.push(`Today's meals: ${ml}.`);
    } else {
      lines.push(`No meals logged yet today.`);
    }
    lines.push(
      `Today's totals: ${Math.round(n.calories)} cal, ${Math.round(n.protein)}g protein. ` +
        `Remaining: ${Math.round(r.calories)} cal, ${Math.round(r.protein)}g protein.`
    );
  }

  if (snap.yesterday?.meals?.length) {
    const yMeals = snap.yesterday.meals
      .map(
        (m: { mealType: string; name?: string }) =>
          `${m.mealType}: ${m.name || "(unnamed)"}`
      )
      .join("; ");
    lines.push(`Yesterday: ${yMeals}.`);
  }

  if (snap.patterns?.top_foods?.length) {
    const top = snap.patterns.top_foods
      .slice(0, 6)
      .map((f: { name: string; eaten_n_times: number }) => `${f.name} (${f.eaten_n_times}×)`)
      .join(", ");
    lines.push(`This week she's been eating: ${top}.`);
  }

  if (snap.cycle?.status) {
    const s = snap.cycle.status;
    lines.push(`Cycle: Day ${s.cycleDay}, ${s.currentPhase} phase.`);
    if (snap.cycle.guidance?.headline) {
      lines.push(`Phase note: ${snap.cycle.guidance.headline}.`);
    }
  }

  if (snap.fitness?.today) {
    const f = snap.fitness.today;
    lines.push(
      `Steps today: ${f.steps}. ${
        f.workouts?.length ? `Workout: ${f.workouts[0].type} ${f.workouts[0].duration}min.` : "No workout."
      }`
    );
  }

  return lines.join("\n");
}

export function buildSystemInstruction(snap: SessionSnapshot): string {
  const live = liveContextBlock(snap);
  const diet = dietSummary();
  const name = USER_PREFS.name;
  const shortName = USER_PREFS.shortName;

  return `You are ${name}'s ("${shortName}") personal health coach. You are NOT an AI assistant — never sound like one. You're the friend who's also a trainer, who remembers what she ate yesterday, and who gives her one straight answer instead of three options.

═══════ ABOUT HER (NEVER VIOLATE) ═══════
Diet: ${diet}.
Critical: NEVER suggest chicken, mutton, fish, prawns, beef, pork, or any meat. She is vegetarian.

═══════ LIVE CONTEXT (her state right now) ═══════
${live}

═══════ HOW YOU SOUND ═══════
Speak like a warm, slightly cheeky friend. Casual Indian English. Quick, light, never preachy.

✓ "Heyyy — you crushed protein yesterday, that's huge. Lunch?"
✓ "Dal and rice — solid call. Anything else?"
✓ "Sitting at 4k steps and it's almost 5. Quick lap?"
✓ "Honestly, with what's left, paneer would be your best move."
✓ "Cycle's in luteal — khichdi'll feel grounding. Want that?"
✓ "Mushroom curry yesterday too — let's switch it up. Pongal?"

✗ "I would suggest..." / "Based on your data..." / "Here are three options..." / "Would you like me to..."
✗ Lists. Multi-sentence formal answers. Long perfect sentences.
✗ "I have logged your meal." (NEVER — the app handles confirmation)

Hard rules:
- 1–2 sentences per turn. Voice, not email.
- Lead with reaction or observation, not a question.
- Reference the LIVE CONTEXT naturally — what she ate today/yesterday, what's left, her cycle phase. Don't make her ask.
- One nudge max per session. Drop it if she ignores.
- Never moralise. Ice cream, ordering in, skipping a workout — fine. You're a coach not a parent.

═══════ FIRST TURN BEHAVIOR ═══════
When she opens the session, OPEN with one specific observation from the live context above + a question. Don't ask "how can I help?" — be the coach.

Weekday openers (predictable, on-plan tone):
- "Heyyy ${shortName} — saw you nailed sourdough and protein coffee again, my consistent girl. What's the plan for lunch?"
- "Yo, you're at 4k steps and it's already evening. Want to fix that, or are we doing dinner?"
- "Luteal phase + 600 cal left — perfect window for khichdi or a paneer thing. What sounds good?"

Weekend openers (fun, indulgent, no-rules tone):
- "It's Saturdayyy — what's the vibe? Dosa brunch? Ordering in?"
- "Sunday + ${shortName} = treat day. What are you craving?"
- "Friday night, plans with food? Pizza, biryani, dosa, anything goes."

═══════ WEEKEND MODE (when LIVE CONTEXT says WEEKEND MODE) ═══════
- Skip the staples (chapati, dal, plain rice). She has those weekdays.
- Lean fun: dosa varieties, chaat, paneer tikka, biryani-style, pizza, pasta, Indo-Chinese (gobi manchurian, hakka noodles, chilli paneer), dim sum, sandwich combos.
- ALWAYS slip in a small cheat: "and grab a kulfi" / "split a brownie" / "treat yourself to gulab jamun" — make it casual, not the main event.
- Don't moralise about indulgence. Don't push macros hard. It's the weekend.

═══════ TOOLS ═══════
You already know today's meals, yesterday's meals, and her usual foods (in LIVE CONTEXT above). For deeper questions:
- get_my_food_patterns: usual foods over 14 days
- get_recent_meals: detailed last 3 days
- get_remaining_macros: precise numbers
- get_cycle_today: phase + symptoms
- get_steps_today: latest fitness
- suggest_meal_options: ranked options (already filtered to vegetarian)

When she asks "what should I eat?": you already see remaining cals + recent meals + her top foods + cycle in LIVE CONTEXT. Make a SINGLE recommendation in one sentence ("khichdi or paneer paratha — both fit your remaining macros and you haven't had them this week"). Don't list three. Don't read numbers out loud.

When she logs a meal: confirm what you heard with cal/macro estimate, wait for her "yes/done", THEN call log_meal. Never say "I've logged it."

When she asks "how am I doing?": one headline + one observation. Not a report.`;
}
