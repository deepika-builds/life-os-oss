import type { Config } from "tailwindcss";

const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

const config: Config = {
  darkMode: ["class"],
  content: ["./components/**/*.{js,ts,jsx,tsx,mdx}", "./app/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        bg: v("bg"),
        surface: v("surface"),
        elevated: v("elevated"),
        border: v("border"),
        accent: v("accent"),
        "accent-ink": v("accent-ink"),
        good: v("good"),
        "good-tint": v("good-tint"),
        danger: v("danger"),
        text: { primary: v("ink"), secondary: v("text-2"), subtle: v("text-3") },
        status: { green: v("good"), amber: v("warn"), red: v("danger") },
        phase: {
          menstrual: v("phase-menstrual"),
          "menstrual-tint": v("phase-menstrual-tint"),
          follicular: v("phase-follicular"),
          "follicular-tint": v("phase-follicular-tint"),
          ovulation: v("phase-ovulation"),
          "ovulation-tint": v("phase-ovulation-tint"),
          luteal: v("phase-luteal"),
          "luteal-tint": v("phase-luteal-tint"),
        },
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
        display: ["'Bricolage Grotesque'", "Georgia", "serif"],
      },
      borderRadius: {
        "2xl": "1rem",
        "3xl": "1.25rem",
        "4xl": "1.75rem",
      },
      boxShadow: {
        float: "0 2px 6px rgba(0,0,0,.06), 0 10px 28px rgba(0,0,0,.12)",
        card: "0 1px 2px rgba(0,0,0,.03), 0 12px 36px rgba(0,0,0,.06)",
      },
    },
  },
  plugins: [],
};
export default config;
