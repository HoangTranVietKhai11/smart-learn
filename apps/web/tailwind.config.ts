import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  darkMode: ["class"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Aptos", "\"Segoe UI Variable\"", "\"Segoe UI\"", "system-ui", "sans-serif"],
        mono: ["\"IBM Plex Mono\"", "\"JetBrains Mono\"", "Consolas", "monospace"]
      },
      colors: {
        ink: "rgb(var(--ink) / <alpha-value>)",
        mist: "rgb(var(--mist) / <alpha-value>)",
        line: "rgb(var(--line) / <alpha-value>)",
        accent: "rgb(var(--accent) / <alpha-value>)",
        accent2: "rgb(var(--accent-2) / <alpha-value>)"
      },
      boxShadow: {
        glow: "0 24px 80px rgba(10, 185, 129, 0.18)"
      },
      keyframes: {
        rise: {
          "0%": { opacity: "0", transform: "translateY(18px)" },
          "100%": { opacity: "1", transform: "translateY(0)" }
        },
        floaty: {
          "0%, 100%": { transform: "translateY(0px)" },
          "50%": { transform: "translateY(-8px)" }
        }
      },
      animation: {
        rise: "rise 600ms ease forwards",
        floaty: "floaty 4s ease-in-out infinite"
      }
    }
  },
  plugins: []
};

export default config;
