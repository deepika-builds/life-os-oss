import type { Config } from "tailwindcss";
const config: Config = {
  content: ["./components/**/*.{js,ts,jsx,tsx,mdx}", "./app/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        bg: "#FAFAFA",
        text: { primary: "#1A1A1A", subtle: "#6B7280" },
        border: "#E5E7EB",
        status: { green: "#22C55E", amber: "#F59E0B", red: "#EF4444" },
        phase: { menstrual: "#F87171", follicular: "#4ADE80", ovulation: "#FBBF24", luteal: "#A78BFA" },
      },
      fontFamily: { sans: ["Inter", "system-ui", "sans-serif"] },
    },
  },
  plugins: [],
};
export default config;
