# Voice Agent UI Preview

Mock-only front-end preview (no backend).

## Run locally

```bash
cd frontend && npm run dev
```

Open [http://localhost:5173](http://localhost:5173) in your browser.

All data and replies are mocked — no API, WebRTC, or microphone required.

## Stack (shadcn-ready)

| Piece | Path |
|--------|------|
| Global styles + Tailwind | `src/index.css` (`@import "tailwindcss"`) |
| shadcn config | `components.json` |
| UI primitives | `src/components/ui/` |
| `cn()` helper | `src/lib/utils.ts` |
| Path alias | `@/*` → `src/*` (Vite + `tsconfig.app.json`) |

### Add more shadcn components

```bash
cd frontend
npx shadcn@latest add button
```

The CLI expects `src/components/ui` so imports like `@/components/ui/button` match the ecosystem.

### Oceanic shimmer background

- Component: `src/components/ui/oceanic-shimmer.tsx`
- Used app-wide in `src/Layout.tsx`
- Demo tile: `src/components/gradient-background-demo.tsx` (About page)
