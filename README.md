<div align="center">
  <img src=".github/assets/readme-header.svg" alt="A wall of windows overlooking a blue city" width="100%" />
  <h1>PaneGrid</h1>
  <p>An experimental multi-pane workspace with browser cells and layout controls.</p>
  <p><sub>React · TypeScript · Express · Gemini</sub></p>
  <p><a href="#overview">Overview</a> &nbsp;·&nbsp; <a href="#quick-start">Quick start</a></p>
</div>

---

## Overview

[Browser cells](src/components/BrowserCell.tsx) and the [control sidebar](src/components/ControlSidebar.tsx) make up the workspace. The [Express server](server.ts) supports Gemini features.

## Quick start

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Set `GEMINI_API_KEY` in `.env.local`; do not commit the key. Use `npm run lint` for TypeScript checks. [Original AI Studio prototype](https://ai.studio/apps/274a754b-ee27-42ac-bfb1-b68c388a518c) (access may be required).
