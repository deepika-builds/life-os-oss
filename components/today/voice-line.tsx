import type { DaySummary } from "@/lib/day-summary";

/**
 * The quiet one-liner (design spec §5.1): grey sentence, one bold emphasis
 * substring, no icon. The sparkle is gone — this is just a voice, not a badge.
 */
export function VoiceLine({ line }: { line: DaySummary["voiceLine"] }) {
  const { text, emphasis } = line;

  // Split on the FIRST occurrence of the emphasis substring and bold that span.
  let content: React.ReactNode = text;
  if (emphasis) {
    const idx = text.indexOf(emphasis);
    if (idx !== -1) {
      content = (
        <>
          {text.slice(0, idx)}
          <b className="font-semibold text-text-primary">{emphasis}</b>
          {text.slice(idx + emphasis.length)}
        </>
      );
    }
  }

  return (
    <p className="mt-3.5 max-w-[300px] text-[14px] leading-[1.55] text-text-secondary">
      {content}
    </p>
  );
}
