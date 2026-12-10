import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        aurvon: {
          teal: "#092B2B",
          "teal-deep": "#062020",
          "teal-soft": "#123D3D",
          cream: "#F4F0E5",
          "cream-card": "#FCFBF7",
          border: "#DDD7C8",
          charcoal: "#172424",
          muted: "#536360",
          orange: "#E87543",
          "orange-hover": "#D56332",
        },
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;
