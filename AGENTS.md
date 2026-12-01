# Agent guide

## Setup and checks
- Run commands from the repository root. Use Node 24 (verified with 24.13.0 and npm 11.6.2).
- Install locked dependencies with `npm ci`; verified here using `npm ci --offline` with cached packages. Prefer the lockfile: package.json dependency ranges are `latest`.
- `npm run dev:all` starts Vite on 127.0.0.1 and the API on port 3001; use the Vite URL printed in the terminal.
- `npm test` runs shared Node workflow tests. `npm run test:server` runs backend and resident HTTP adapter integration tests; run both.
- `npm run build` runs strict TypeScript checking and a production Vite build into `dist/`. It passes with React Router `use client` bundling warnings.
- There is no lint script or automated browser test suite. The TypeScript build excludes the test file; run both tests and build for logic changes.

## Structure and conventions
- This is **Resolve**, a React + TypeScript resident maintenance demo. `server/` contains the Express + SQLite backend. There is no real authentication. Optional model integration is configured through a root .env file; never read or expose credentials.
- `web/src/main.tsx` contains components and React Router routes; `web/src/style.css` holds global styles. Follow existing functional components, hooks, single quotes, and semicolons; avoid unrelated reformatting.
- `web/src/api.ts` is the HTTP adapter boundary. Keep persistence and future endpoint integration there rather than adding storage calls to UI components.
- `shared/types.ts` defines ticket contracts and exact status strings. `shared/workflow.ts` owns confirmation transitions; its `.ts` import extension supports direct Node test execution. Use type-only imports for types.
- Only a ticket in `awaiting resident confirmation` can be confirmed. Approval resolves it; rejection changes it to `awaiting update`, preserving ticket identity and event history. A worker completion report alone must not resolve a ticket.
- Preserve resident scoping in list and mutation operations. The backend independently enforces resident scope and workflow rules.
- Cancellation closes an open request while preserving its record and activity history. Exclude cancelled requests from open counts and duplicate matching; resolved and cancelled requests cannot be cancelled again.

## Demo checks and pitfalls
- Tickets persist in SQLite; sessionStorage key `resident` controls resident selection. Sign-out does not clear tickets. `npm run db:reset` deletes ticket data and restores seeds. Old localStorage tickets are not imported.
- With fresh storage, Mina (Unit 204) has three tickets, including a faucet awaiting confirmation; Alex (Unit 108) has none. Manually check approval/rejection, resident switching, and reporting a faucet/drip issue with explicit duplicate-link confirmation after relevant UI changes. Reset tickets between approval and rejection checks.
- The assistant uses the coordinator API when available. The manual form remains usable without AI and retains its scripted faucet duplicate suggestion. Keep their labeling accurate.
- Do not edit or commit generated `dist/`, `node_modules/`, `.env*`, or ignored local reference files (`FixerUpperPlan.docx`, `resident-reference.*`). No hosting is configured.
