<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Design system

Before generating or restyling any UI, read `./DESIGN.md`. That file is the contract for colors, typography, spacing, surfaces, and radius. Start with §0: it says which rules apply to the signed-in app (Geist, six text sizes, outlined panels without shadows) and which to the public pages, which keep their own look (§9).
