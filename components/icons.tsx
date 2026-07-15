import type { SVGProps } from "react";

export interface IconProps extends SVGProps<SVGSVGElement> {
  size?: number;
}

/**
 * Shared icon props. strokeWidth is in 24-unit viewBox space, so the rendered
 * stroke scales with size (1.8 × size/24) — bump strokeWidth for sizes < ~16
 * (e.g. size={11} strokeWidth={3.4}). Decorative by default (aria-hidden);
 * override with aria-hidden={false} role="img" aria-label="…" when semantic.
 */
function base({ size = 21, ...props }: IconProps) {
  return {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    ...props,
  };
}

export const IconHome = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M3 10.5 12 3l9 7.5" />
    <path d="M5 9.5V21h14V9.5" />
  </svg>
);

export const IconCycle = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 3.5a8.5 8.5 0 0 1 0 17" fill="currentColor" stroke="none" opacity=".22" />
  </svg>
);

export const IconLotus = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 21c-1.5-1.2-3-3.3-3-5.5C9 13 10.3 11 12 9.5c1.7 1.5 3 3.5 3 6 0 2.2-1.5 4.3-3 5.5Z" />
    <path d="M12 21c2.8 0 6.5-1.6 7.5-5.5-2.2-.5-4.2 0-5.6 1.2M12 21c-2.8 0-6.5-1.6-7.5-5.5 2.2-.5 4.2 0 5.6 1.2" />
  </svg>
);

export const IconSerum = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M9 3h6M12 3v4" />
    <rect x="8" y="7" width="8" height="13" rx="3" />
    <path d="M8 13h8" opacity=".6" />
  </svg>
);

export const IconMove = (p: IconProps) => (
  <svg {...base(p)}>
    <polyline points="3 12 7 12 10 5 14 19 17 12 21 12" />
  </svg>
);

export const IconMic = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="9" y="3.5" width="6" height="11" rx="3" />
    <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0" />
    <path d="M12 18v2.5" />
  </svg>
);

export const IconPlus = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);

export const IconMinus = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M5 12h14" />
  </svg>
);

export const IconCheck = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M20 6 9 17l-5-5" />
  </svg>
);

export const IconChevronRight = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="m9 18 6-6-6-6" />
  </svg>
);

export const IconSearch = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </svg>
);

export const IconCamera = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4 7h3l2-3h6l2 3h3v12H4z" />
    <circle cx="12" cy="12.5" r="3.4" />
  </svg>
);

export const IconScan = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="3.5" y="6" width="17" height="12" rx="2.5" />
    <path d="M7 8.5v7M10 8.5v7M12.7 8.5v7M15.4 8.5v7M18 8.5v7" />
  </svg>
);

export const IconTrash = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6" />
  </svg>
);

export const IconX = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M18 6 6 18M6 6l12 12" />
  </svg>
);

export const IconBookmark = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M6 3.5h12a1 1 0 0 1 1 1V21l-7-4.2L5 21V4.5a1 1 0 0 1 1-1Z" />
  </svg>
);
