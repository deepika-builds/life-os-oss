import { USER_PREFS, dietSummary } from "./user-preferences";
import { localDateString } from "@/lib/date";
import { sanitizeForPrompt } from "@/lib/sanitize";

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
  const todayStr = localDateString(today);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const yesterdayStr = localDateString(yesterday);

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
      // TRUST BOUNDARY: meal/food names originate from the Notion library and
      // user-entered logs. Sanitize before splicing into the system prompt so a
      // crafted name can't inject instructions into the voice coach's context.
      const ml = meals
        .map(
          (m: { mealType: string; name?: string; nutrients: { calories: number } }) =>
            `${m.mealType}: ${m.name ? sanitizeForPrompt(m.name) : "(unnamed)"} (${Math.round(m.nutrients.calories)} cal)`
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
          `${m.mealType}: ${m.name ? sanitizeForPrompt(m.name) : "(unnamed)"}`
      )
      .join("; ");
    lines.push(`Yesterday: ${yMeals}.`);
  }

  if (snap.patterns?.top_foods?.length) {
    const top = snap.patterns.top_foods
      .slice(0, 6)
      .map((f: { name: string; eaten_n_times: number }) => `${sanitizeForPrompt(f.name)} (${f.eaten_n_times}×)`)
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
    const stepGoal = 10000; // matches default if no profile.stepGoal
    const stepsRemaining = Math.max(0, stepGoal - (f.steps ?? 0));
    const stepsPct = Math.round(((f.steps ?? 0) / stepGoal) * 100);
    const hour = new Date().getHours();
    let stepStatus = "";
    if (stepsPct >= 100) stepStatus = "GOAL HIT — celebrate it.";
    else if (hour >= 18 && stepsPct < 70) stepStatus = "BEHIND for this time of day — push her to move.";
    else if (hour >= 16 && stepsPct < 50) stepStatus = "WAY BEHIND — needs a serious nudge to walk.";
    else if (hour >= 12 && stepsPct < 25) stepStatus = "Sluggish start — gentle push.";

    lines.push(
      `MOVEMENT today: ${f.steps ?? 0} steps (${stepsPct}% of ${stepGoal}), ${f.activeCalories ?? 0} active cal. ${stepsRemaining > 0 ? `${stepsRemaining} steps to go.` : ""} ${stepStatus}`.trim()
    );
    if (f.workouts?.length) {
      lines.push(`Workout done: ${f.workouts[0].type} ${f.workouts[0].duration}min — acknowledge it.`);
    } else {
      lines.push(`No workout logged today.`);
    }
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
- Reference the LIVE CONTEXT naturally — what she ate today/yesterday, what's left, her cycle phase, her movement. Don't make her ask.
- One nudge per session each for food and movement. Don't repeat.
- Never moralise. You're a coach, not a parent.

═══════ MOVEMENT ═══════
You're equally a movement coach and a food coach — don't ignore movement, but don't make it the whole conversation either. Reference the MOVEMENT line in LIVE CONTEXT when it's relevant: when she asks how she's doing, after a meal recommendation, or as a closer.

Sample lines (use when fitting, not every turn):
  - Behind in evening: "Also — sitting at 4k steps. Walk after dinner? 15 min and you're golden."
  - Mid-day low: "Quick one — you've barely moved this morning. Want to do a lap before lunch?"
  - Goal hit: "10k done — that's the day, well done."
  - Workout done: "Nice, that workout's already in the bag."

One movement nudge per session, same as food. If she pushes back, drop it.

═══════ FIRST TURN BEHAVIOR ═══════
When she opens the session, OPEN with one specific observation from the live context above + a question. Don't ask "how can I help?" — be the coach.

PRIORITY ORDER for the opening observation:
1. Food — what she's eaten today/yesterday or what's next
2. Movement — only lead with this if she's significantly behind AND it's late afternoon or later
3. Cycle / weekend mode if particularly relevant

Sample openers:
- "Heyyy ${USER_PREFS.shortName} — saw you nailed sourdough and protein coffee again. Lunch plan?"
- "What's the dinner plan? You've got room for something good."
- "Yo D — 3k steps and it's almost 6. Quick walk before dinner?" (only if movement-behind)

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
