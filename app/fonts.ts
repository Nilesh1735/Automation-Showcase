import localFont from "next/font/local";

// Schibsted Grotesk (SIL Open Font License 1.1, see app/fonts) is the only typeface. Self-hosted, so no request
// goes to Google. Copied from the Studio site (Nilesh1735/testans, src/app/fonts.ts).
export const schibstedGrotesk = localFont({
  src: "./fonts/schibsted-grotesk-latin-wght-normal.woff2",
  variable: "--font-brand",
  weight: "400 900",
  display: "swap"
});
