# Design

The Automation Showcase follows the AgentNine Studio design system: `DESIGN.md` in `Nilesh1735/testans`, branch `studio-preview`. It applies it the same way as the Websites Showcase (`Nilesh1735/ECOM`, `apps/web`), whose styles are ported into `app/globals.css` (the `.anc` classes) and whose components are ported into `components/`.

## From the Studio and the Websites Showcase

- White ground. Text `#17181A`, secondary `#62666D`, hairlines `#E2E4E7`, soft panels `#F6F7F9`, racing red `#D51520` for emphasis, `#0F1012` for the footer.
- Geist only, through `next/font` (600 for headings, tight tracking). No italic or serif accents, no eyebrow labels above headings, no em dashes.
- Pill buttons and chips; 20 to 40px card radii; real screenshots in browser frames, shown whole (16:10, no crop).
- The Studio service bar with "AI & automation" marked as the current page, the sticky header with the Studio mark and "Automation Showcase", a red closing band and a dark footer with the mark on its white tile.
- ↗ only on links that leave the site, with "(opens in a new tab)" for screen readers.
- Reduced motion: no smooth scrolling and no hover lift.

## Specific to this showcase

- **Single-card sections.** When a section has one entry, the card sits beside its screenshot instead of leaving half the row empty. Below 1024px it stacks like every other card.
- **Sign-in note.** For a tool that needs an account, a soft panel with a hairline under "Try it live ↗": "Sign-in needed. Ask us on WhatsApp for access."
- **Closing band**: "Have a workflow to automate?"
- **Sample notice**: sample build pages and their admins start with a dark bar: "Sample build by AgentNine Studio · The conversations and records aren't real", with a link to the sample admin (or back to the sample).
- **Sample builds** sit in white panels with a hairline and a 20px radius, the same as the Studio's cards. Status uses the existing pills: plain for neutral, ink for "Due today", red only for what needs attention (overdue follow-ups, a chat handed to the team, a stopped workflow step). The lead pipeline board has five columns on wide screens, three on tablets and one on phones. The workflow marks one step done every 0.8 seconds, with no movement, and its log carries the details.
- **Sample admins** reuse the same panels with keyboard tabs (arrow keys, Home and End). Each admin has its own sign-in page: "Sign in with the details we gave you", with a WhatsApp link.
- **Notes beside each sample**: "In a real build", plain lines between hairlines, saying what a real build adds and what is paid separately.
- **Share image**: the dark footer ground, the mark on its white tile, Geist 600 and a short red bar (`lib/og.tsx`).
