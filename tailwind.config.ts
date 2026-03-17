import type { Config } from "tailwindcss";
const config: Config = {
  content: ["./components/**/*.{js,ts,jsx,tsx,mdx}", "./app/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        bg: "#FFFFFF",
        surface: "#F5F5F5",
        text: { primary: "#0A0A0A", secondary: "#404040", subtle: "#8A8A8A" },
        border: "#E8E8E8",
        status: { green: "#34D399", amber: "#FBBF24", red: "#F87171" },
        phase: { menstrual: "#F87171", follicular: "#34D399", ovulation: "#FBBF24", luteal: "#A78BFA" },
        accent: "#0A0A0A",
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
        display: ["'Bricolage Grotesque'", "Georgia", "serif"],
      },
      borderRadius: {
        "2xl": "1rem",
        "3xl": "1.25rem",
      },
    },
  },
  plugins: [],
};
export default config;
