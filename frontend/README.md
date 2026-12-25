# FairSeat frontend

A React app written in TypeScript, built with Vite and styled with Tailwind CSS.

## Set up

You need Node.js 24 or later, and the API from `../backend` running on port 4000.

```sh
npm install
npm run dev
```

The app opens at http://localhost:5173. If the API runs at another address, copy `.env.example` to `.env` and change `VITE_API_URL`.

The built app expects the API at its own address. The [backend README](../backend/README.md#set-up) explains how to run both at one address.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Starts the app and reloads on changes |
| `npm run test` | Runs the tests. They need neither a browser nor the API. |
| `npm run check` | Runs lint, type checks and tests |
| `npm run format` | Formats the code |
| `npm run build` | Builds the app for production into `dist/` |

## Folders

```
src/
  app/           Starts the app: the router, data loading setup and error pages
  components/
    layout/      Header, footer and the frame around every page
    ui/          Small building blocks: Button, Badge, Skeleton, Reveal
  features/      One folder per feature, like the modules of the backend
  hooks/         Hooks that more than one feature uses
  lib/           Small helpers with no feature logic: API calls, formatting
  index.css      The design system: colours, text styles and motion
```

Rules and texts that can be wrong live in plain `.ts` files without React, such as `event-form.ts` or `turn.ts`. Their tests sit next to them. The pages themselves have no automatic tests.

**Times.** The times of an event are always shown as the clocks at the venue show them. Pass `event.timeZone` to `formatDateTime`. Leave it out only for moments that are about the visitor, such as when a device was last used.

A feature keeps its API calls (`*.api.ts`), its types (`*.types.ts`), its data hooks and its pages together.

## Design rules

The look follows the `landing-page-design` skill from [elayadesign/ai-design-skills](https://github.com/elayadesign/ai-design-skills). The main rules:

- **Text** uses the named styles from `index.css`, such as `heading-3`, `title-1`, `body-3` and `caption-2`. Never set a loose size and weight.
- **Spacing** uses only 0, 2, 4, 8, 12, 16, 24, 32, 40, 48, 64, 80 and 96 pixels. In Tailwind classes these are `0`, `0.5`, `1`, `2`, `3`, `4`, `6`, `8`, `10`, `12`, `16`, `20` and `24`.
- **Colours** come from the names in `index.css`, such as `bg-surface`, `text-ink-secondary` and `border-line`.
- **Font:** Geist only. No italics, and no weight above semibold.
- **Icons:** Phosphor only.
- **Backgrounds** are flat. The only gradient is on the text of the home page's main heading.
- **Motion** uses the default curve from `index.css`, changes only position and opacity, and is reduced for visitors who ask for less movement.
- **Copy** uses sentence case and no hyphens.
