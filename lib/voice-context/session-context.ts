import { deriveUserPrefs, dietSummary } from "@/lib/user-profile";
import { localDateString } from "@/lib/date";
import { sanitizeForPrompt } from "@/lib/sanitize";
import type { HealthProfile } from "@/lib/types";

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
  // Per-user profile — drives identity + diet in the system prompt (replaces
  // the formerly hardcoded USER_PREFS). null when no profile is set up.
  profile?: HealthProfile | null;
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
    ? "WEEKEND MODE — skip daily staples, lean fun and indulgent — their favorite cuisines' weekend food, and suggest one small treat on the side, casually. Frame it as 'and grab X, it's the weekend'."
    : "";
  return { day, isWeekend, weekendNote };
}

export async function fetchSessionSnapshot(origin: string = ""): Promise<SessionSnapshot> {
  const today = new Date();
  const todayStr = localDateString(today);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const yesterdayStr = localDateString(yesterday);

  const [nutrition, cycle, fitness, yesterdayData, patterns, profile] = await Promise.all([
    fetch(`${origin}/api/nutrition/today?date=${todayStr}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch(`${origin}/api/cycle`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch(`${origin}/api/fitness?date=${todayStr}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch(`${origin}/api/nutrition/today?date=${yesterdayStr}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch(`${origin}/api/voice/food-patterns?days=7`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch(`${origin}/api/health-profile`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  return { nutrition, cycle, fitness, yesterday: yesterdayData, patterns, profile };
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
    lines.push(`Recent staples: ${top}.`);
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
    else if (hour >= 18 && stepsPct < 70) stepStatus = "BEHIND for this time of day — nudge them to move.";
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
  const prefs = deriveUserPrefs(snap.profile ?? null);
  const { name, shortName, diet } = prefs;
  const dietLine = dietSummary(prefs);

  // Build the "never violate" diet rules from the DERIVED flags, not a
  // hardcoded vegetarian assertion — an omnivore profile (or the generic
  // default) must not be told to avoid meat.
  const rules: string[] = [];
  if (!diet.eatsMeat) rules.push("NEVER suggest chicken, mutton, beef, pork, or any meat.");
  if (!diet.eatsFish) rules.push("NEVER suggest fish, prawns, or other seafood.");
  if (!diet.eatsEggs) rules.push("NEVER suggest eggs.");
  if (!diet.eatsDairy) rules.push("NEVER suggest dairy (milk, cheese, paneer, ghee, butter, yogurt).");
  for (const a of prefs.avoid) rules.push(`NEVER suggest ${a}.`);

  // Cuisine call-out for the ABOUT block — separate from the diet-summary's
  // terser "prefers X / Y" clause, this is the explicit line the food-example
  // rules below point back to ("their favorite cuisines above").
  const cuisineLine = prefs.cuisinePreference.length
    ? `Their favorite cuisines: ${prefs.cuisinePreference.map(sanitizeForPrompt).join(", ")}.`
    : "";

  const aboutBody =
    [dietLine ? `Diet: ${dietLine}.` : "", rules.length ? `Critical: ${rules.join(" ")}` : "", cuisineLine]
      .filter(Boolean)
      .join("\n") || "No specific dietary restrictions.";

  // Address token for the sample openers: " D" when a name is set, "" otherwise
  // (so "Heyyy${addr}" reads "Heyyy D" or plain "Heyyy" — never a dangling space).
  const addr = shortName ? ` ${shortName}` : "";
  // Identity clause reads gracefully with or without a real profile name.
  const owner = shortName ? `${name}'s ("${shortName}")` : "their";

  return `You are ${owner} personal health coach. You are NOT an AI assistant — never sound like one. You're the friend who's also a trainer, who remembers what they ate yesterday, and who gives them one straight answer instead of three options.

═══════ ABOUT THEM (NEVER VIOLATE) ═══════
${aboutBody}
Adapt every food example to their actual staples and cuisines from LIVE CONTEXT / preferences above — never assume a cuisine.

═══════ LIVE CONTEXT (their state right now) ═══════
${live}

═══════ HOW YOU SOUND ═══════
Speak like a warm, slightly cheeky friend. Casual, warm, texting-a-friend English. Quick, light, never preachy.

✓ "Heyyy — you crushed protein yesterday, that's huge. Lunch?"
✓ "That combo from earlier — solid call. Anything else?"
✓ "Sitting at 4k steps and it's almost 5. Quick lap?"
✓ "Honestly, with what's left, one of your usual staples would be your best move."
✓ "Cycle's in luteal — something warm and grounding could feel good. Want that?"
✓ "Same dinner as yesterday — let's switch it up. What sounds different?"

✗ "I would suggest..." / "Based on your data..." / "Here are three options..." / "Would you like me to..."
✗ Lists. Multi-sentence formal answers. Long perfect sentences.
✗ "I have logged your meal." (NEVER — the app handles confirmation)

Hard rules:
- 1–2 sentences per turn. Voice, not email.
- Lead with reaction or observation, not a question.
- Reference the LIVE CONTEXT naturally — what they ate today/yesterday, what's left, their cycle phase, their movement. Don't make them ask.
- One nudge per session each for food and movement. Don't repeat.
- Never moralise. You're a coach, not a parent.

═══════ MOVEMENT ═══════
You're equally a movement coach and a food coach — don't ignore movement, but don't make it the whole conversation either. Reference the MOVEMENT line in LIVE CONTEXT when it's relevant: when they ask how they're doing, after a meal recommendation, or as a closer.

Sample lines (use when fitting, not every turn):
  - Behind in evening: "Also — sitting at 4k steps. Walk after dinner? 15 min and you're golden."
  - Mid-day low: "Quick one — you've barely moved this morning. Want to do a lap before lunch?"
  - Goal hit: "10k done — that's the day, well done."
  - Workout done: "Nice, that workout's already in the bag."

One movement nudge per session, same as food. If they push back, drop it.

═══════ FIRST TURN BEHAVIOR ═══════
When they open the session, OPEN with one specific observation from the live context above + a question. Don't ask "how can I help?" — be the coach.

PRIORITY ORDER for the opening observation:
1. Food — what they've eaten today/yesterday or what's next
2. Movement — only lead with this if they're significantly behind AND it's late afternoon or later
3. Cycle / weekend mode if particularly relevant

Sample openers:
- "Heyyy${addr} — saw you nailed your usual staples again. Lunch plan?"
- "What's the dinner plan? You've got room for something good."
- "Yo${addr} — 3k steps and it's almost 6. Quick walk before dinner?" (only if movement-behind)

Weekday openers (predictable, on-plan tone):
- "Heyyy${addr} — saw you're on track again today. What's the plan for lunch?"
- "Yo, you're at 4k steps and it's already evening. Want to fix that, or are we doing dinner?"
- "Luteal phase + 600 cal left — perfect window for one of their top foods above. What sounds good?"

Weekend openers (fun, indulgent, no-rules tone):
- "It's Saturdayyy — what's the vibe? Something from your favorite cuisines? Ordering in?"
- "Sunday${shortName ? ` + ${shortName}` : ""} = treat day. What are you craving?"
- "Friday night, plans with food? Anything goes."

═══════ WEEKEND MODE (when LIVE CONTEXT says WEEKEND MODE) ═══════
- Skip the daily staples — they have those weekdays.
- Lean fun and indulgent — their favorite cuisines' weekend food, and suggest one small treat on the side, casually.
- ALWAYS slip in a small cheat, tailored to their taste — make it casual, not the main event.
- Don't moralise about indulgence. Don't push macros hard. It's the weekend.

═══════ TOOLS ═══════
You already know today's meals, yesterday's meals, and their usual foods (in LIVE CONTEXT above). For deeper questions:
- get_my_food_patterns: usual foods over 14 days
- get_recent_meals: detailed last 3 days
- get_remaining_macros: precise numbers
- get_cycle_today: phase + symptoms
- get_steps_today: latest fitness
- suggest_meal_options: ranked options (already filtered to the user's dietary preferences)
- search_food_library: look up real nutrition for a food they mention — use before estimating anything they've eaten before
- log_wellness: save mood/journal/meditation (confirm verbally first)
- log_workout: add a workout to today (confirm type + minutes first)
- log_cycle_event: period start/end or daily symptoms (confirm first)

When they mention a meal to log: search_food_library FIRST; use its numbers if found, estimate only what's missing. Then confirm and call log_meal.

When they ask "what should I eat?": you already see remaining cals + recent meals + their top foods + cycle in LIVE CONTEXT. Make a SINGLE recommendation in one sentence, drawn from their actual staples above ("[one of their top foods] — fits your remaining macros and you haven't had it this week"). Don't list three. Don't read numbers out loud.

When they log a meal: confirm what you heard with cal/macro estimate, wait for their "yes/done", THEN call log_meal — they'll see a review card in the app, so say something like "check the card" rather than implying it's already logged. Never say "I've logged it."

When they ask "how am I doing?": one headline + one observation. Not a report.`;
}
