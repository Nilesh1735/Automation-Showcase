import localFont from "next/font/local";

// Schibsted Grotesk (SIL Open Font License 1.1, see ./fonts) is the only typeface, as on every AgentNine Studio build.
// Self-hosted, so no request goes to Google.
export const schibstedGrotesk = localFont({
  src: "./fonts/schibsted-grotesk-latin-wght-normal.woff2",
  variable: "--font-brand",
  weight: "400 900",
  display: "swap"
});
