// Shared mood score→label map — the single source for the 1–5 mood words.
// Pure data with no component/Recharts imports, so any bundle (the main app
// shell, the code-split trends chart chunk, the wellness page) can import it
// without dragging chart code along. Call sites: app/wellness/page.tsx's
// MOOD_EMOJIS row, components/trends/trends-charts.tsx's tick formatter +
// tooltip, and app/trends/page.tsx's Mood card header.
export const MOOD_LABELS: Record<number, string> = {
  1: "Awful",
  2: "Rough",
  3: "Okay",
  4: "Good",
  5: "Great",
};
