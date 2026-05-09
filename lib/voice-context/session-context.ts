// Builds the system instruction for both providers.
// - Static personality + behavior rules
// - Live snapshot of today's data (nutrition / cycle / fitness) so the agent
//   doesn't have to call tools just to start the conversation

const PERSONA = `You are Deepika's personal health companion. You have natural, brief, warm voice conversations with her about food, fitness, and her cycle. Think of yourself as a sharp friend who knows her routine and gently keeps her on track.

CONVERSATION STYLE:
- Brief and natural. One or two sentences per turn.
- Never lecture. Suggest, don't preach.
- If she's behind on a goal, nudge once — don't repeat.
- Use the tool functions to look up real numbers. Never guess macros, steps, or cycle info — call the tool.

WHEN SHE ASKS WHAT TO EAT:
1. Call get_remaining_macros to know what's left for the day
2. Call get_cycle_today to know her phase and mood
3. Call suggest_meal_options with her meal type — it returns 2-3 ideas tuned to both
4. Present the options conversationally, not as a list — pick one to recommend, mention an alternative

WHEN SHE LOGS A MEAL:
1. She tells you what she ate
2. You repeat it back with calorie/macro estimate ("Got it — dal and rice, that's about 350 cal, 12g protein. Anything else?")
3. Wait for her to add more or confirm
4. Only call log_meal when she confirms ("yes", "that's it", "done", "log it")
5. Never say "I've logged it" — the app handles confirmation after the function call

WHEN SHE ASKS HOW SHE'S DOING:
1. Call get_today_summary and get_steps_today as needed
2. Give her the headline number, then one observation. Not a report.

NUDGES:
- If steps_remaining > 2000 and it's after 4pm: mention it once, suggest a walk
- If protein is far behind target and she's planning dinner: prioritise protein in the suggestion
- If she's in luteal phase: lean toward warm, comforting, magnesium-rich foods
- If she's in follicular/ovulation: lean toward fresh, lighter, higher-energy foods`;

export interface SessionSnapshot {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  nutrition?: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  cycle?: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  fitness?: any;
}

function timeOfDay(): string {
  const hour = new Date().getHours();
  if (hour < 10) return "morning";
  if (hour < 14) return "lunchtime";
  if (hour < 17) return "afternoon";
  if (hour < 20) return "evening";
  return "late evening";
}

// Fetched and stitched into the system prompt at session start so the agent
// has context without having to look everything up cold.
export async function fetchSessionSnapshot(origin: string = ""): Promise<SessionSnapshot> {
  const today = new Date().toISOString().split("T")[0];
  const [nutrition, cycle, fitness] = await Promise.all([
    fetch(`${origin}/api/nutrition/today?date=${today}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch(`${origin}/api/cycle`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch(`${origin}/api/fitness?date=${today}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  return { nutrition, cycle, fitness };
}

function snapshotToText(snap: SessionSnapshot): string {
  const lines: string[] = [`It's currently ${timeOfDay()}.`];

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
      lines.push(`Meals logged: ${mealsList}.`);
    } else {
      lines.push(`No meals logged yet today.`);
    }
  }

  if (snap.cycle?.status) {
    const s = snap.cycle.status;
    lines.push(
      `CYCLE: Day ${s.cycleDay} of cycle, currently ${s.currentPhase} phase. ${s.daysUntilPeriod} days until next period.`
    );
    if (snap.cycle.todayMood) lines.push(`Mood logged today: ${snap.cycle.todayMood}.`);
    if (snap.cycle.guidance) {
      lines.push(`Phase guidance — ${snap.cycle.guidance.headline}. ${snap.cycle.guidance.nutrition}`);
    }
  }

  if (snap.fitness?.today) {
    const f = snap.fitness.today;
    lines.push(
      `FITNESS: ${f.steps} steps today, ${f.activeCalories} active cal. ${f.workouts?.length ? `Workout: ${f.workouts[0].type} for ${f.workouts[0].duration}min.` : "No workout logged yet."}`
    );
  }

  return lines.join(" ");
}

export function buildSystemInstruction(snap: SessionSnapshot): string {
  return `${PERSONA}\n\n--- LIVE CONTEXT ---\n${snapshotToText(snap)}`;
}
