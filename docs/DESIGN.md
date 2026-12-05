# Design: Exam-Ready Data Governance

The app and landing page share one look: an **examiner's binder**. Governance evidence is read like a
file of exhibits, so the screens borrow from paper: tabbed dividers, numbered exhibits, a stamped
status, and a clean one-page summary. The app is titled with the pack's plain name. The bank in the
data, Kestrelmoor Bank, is fictional.

## Audience and voice

Compliance officers, data governance leads and the examiners they answer to. They need to point at
evidence quickly: where the data is, who can see it, where a number came from, and whether checks ran.

Voice: plain, factual, slightly formal. Say what the controls show ("1 classified column has no
protection tag"), never that the bank is compliant. Monospace for object names, roles and values.

## Palette

Light is the default (most live packs default to dark). Both schemes pass WCAG AA for text
(`scripts/check-contrast.mjs`).

| Token | Light | Dark | Use |
|---|---|---|---|
| `--paper` | `#F7F4EE` | `#14161A` | Page background (binder paper) |
| `--sheet` | `#FFFFFF` | `#1B1E23` | Cards and exhibits |
| `--sheet-2` | `#F0ECE3` | `#23272E` | Insets, table headers |
| `--rule` | `#DDD6C8` | `#323741` | Hairlines |
| `--ink` | `#1C232B` | `#ECEAE4` | Primary text |
| `--ink-2` | `#4D5560` | `#B4B8BF` | Secondary text |
| `--slate` | `#22303D` | `#0E1116` | Header band |
| `--copper` | `#A4471F` | `#E8885C` | Accent: active tab, primary action, focus |
| `--pass` | `#2B7A4B` | `#6BCB8F` | Expectation met, protected |
| `--fail` | `#B0281F` | `#FF8A80` | Violation, unprotected, over-granted |
| `--warn` | `#8A5A00` | `#E9B949` | Needs review |
| `--ai` | `#5A4A9C` | `#B6A8F0` | AI-drafted text and staged progress |

## Type

- Headings: **Source Serif 4** (600), like a printed report.
- Body: **Public Sans** (400/500/600), a plain government-style sans.
- Data: **JetBrains Mono** for object names, roles, IDs and figures.

All three are OFL fonts served by `next/font` (no CDN). The landing page reuses the built files from
`docs/fonts/`.

## Layout

- A slate header band with the logo and the Sample/Live switch. Below it, **folder tabs** for the four
  screens (Inventory, Who sees what, Lineage, Evidence pack); the active tab joins the paper like a
  binder divider. No sidebar.
- An **exam file strip** under the tabs: bank, as-of date, and one chip per open finding. Each chip
  links to the screen that shows it.
- Screens are numbered exhibits ("Exhibit A · Sensitive data inventory"), with KPIs first, a chart,
  then a filterable table and a drill-down drawer.
- Phones (390 px): the tabs scroll sideways inside their own strip, tables scroll inside their box,
  and the side-by-side role comparison stacks.

## Motion

Short fades on screen changes (`animation-fill-mode: backwards`, so dialogs aren't trapped in a
stacking context), skeletons while loading, and staged progress steps for live calls. Respects
`prefers-reduced-motion`.

## Logo mark

A rounded copper square holding a binder tab and a check:

```svg
<svg viewBox="0 0 32 32" aria-hidden="true">
  <rect width="32" height="32" rx="7" fill="#A4471F"/>
  <path d="M8 9h7l2 3h7v11H8z" fill="none" stroke="#FFF7EF" stroke-width="2.2" stroke-linejoin="round"/>
  <path d="M12.5 17.5l2.6 2.6 4.6-5" fill="none" stroke="#FFF7EF" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
```

## What it avoids

No dark-first graphite, no sidebar navigation, no amber/lime/teal accents used by other packs, no
gradient hero. No invented product brand.

## Phone and accessibility

- Below `md` (768px) every `.tbl` stacks: header row hidden, each row becomes a card, and each cell shows its column label (`data-label`, copied from the `th` text by `useStackLabels` in `components/Shell.tsx`). Key numbers never sit behind a horizontal scroll. At `md` and up the tables are unchanged.
- Functional text is at least 11px (eyebrows, exhibit labels, table headers, tab numbers, chart labels). Input placeholders use `--muted` (AA on white).
- Table rows open their detail on click, and each row's first cell holds a real `<button>`, so keyboard users reach the same action.
- The page has no horizontal scroll at 390px. Folder tabs and the exam-file strip scroll inside their own container.
- `app/not-found.tsx` and `app/icon.svg` (the logo mark) cover missing routes and the tab icon.
