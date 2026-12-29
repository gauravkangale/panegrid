# PaneGrid

**A workspace, not another tab bar.**

[Open PaneGrid ↗](https://pad-67122.web.app/)

<img width="1470" alt="PaneGrid four-pane homepage in the drafting theme" src="https://github.com/user-attachments/assets/dbaa1174-507f-4773-985f-6f38dab32b2c" />

PaneGrid is a minimalist split-pane browsing workspace for research, development and everyday multitasking. Arrange up to 16 independent website panes on a single screen, resize them directly, and restore named workspaces when you return.

## Features

- Adjustable 1–16 pane layouts with drag-to-resize and swap controls.
- Individual search, navigation, zoom, bookmarks, lock and focus mode.
- Saved workspaces, duplicate panes and recently closed pane recovery.
- Click a pane number to return home; reload or reset the visible grid together.
- Light and dark drafting-inspired themes with reduced-motion support.
- Local browser storage for workspace preferences; bounded public website previews with private-network blocking and script isolation.

## Stack

React · TypeScript · Tailwind CSS · Vite · Node.js · Express

## Run locally

Requires Node.js 22 or newer. No API key is needed.

```sh
npm ci --include=dev
npm run dev
```

Open the address printed in your terminal.

```sh
npm run lint
npm run build
npx tsx --test tests/*.test.ts
```

> Some websites disable embedding or require sign-in in a regular browser. Use Open in Browser for those sites. The Firebase-hosted workspace loads without waiting for a server. Public page previews that require the sandboxed backend may briefly wait for the free preview service to wake. No credentials are sent to the preview service.
