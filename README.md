# Resolve
Resident-facing maintenance demo. React + TypeScript + Vite.

## Start
Use Node.js 24 (`nvm use`), then run `npm ci` and `npm run dev:all`. Open the Vite URL printed in the terminal. The API runs on `http://127.0.0.1:3001`; Vite proxies `/api` to it.

`npm run build` checks frontend and backend TypeScript and builds the frontend to `dist`. Run both `npm test` and `npm run test:server` to check the shared confirmation rules and backend workflow. CI runs all three checks. `npm run test:ui` checks the resident chat and navigation layouts.

`npm run dev` starts only the frontend. `npm run dev:server` starts only the API and creates a seeded SQLite database on first start. See [server/README.md](server/README.md) and [docs/API.md](docs/API.md).

## Demo
Landing → Sign in → Mina, Unit 204 → Review repair. Rejecting keeps the original request open; confirming resolves it. Report an issue with the manual form, or use the assistant when configured. The assistant asks clarifying questions and requires an explicit decision before linking duplicates. Alex starts with an empty workspace.

The resident UI reads and updates tickets through the Express + SQLite API. Tickets persist in `server/data/resolve.db`; resident selection uses sessionStorage and theme preferences use localStorage. Old browser-local tickets are not imported. Recent chats saves sent conversations in the same SQLite database, including conversations that have not produced a request. New request starts a fresh chat without leaving the workspace. Existing databases migrate automatically on API startup; no reset is required. Run `npm run db:reset` to restore the seeded database; this deletes demo ticket data and chat history. There is no real authentication. Optional AI setup is in [docs/AI.md](docs/AI.md); without a provider key, the manual form remains available.

## Handoff
`web/src/api.ts` is the HTTP adapter boundary. `shared/types.ts` describes the resident ticket contract, including cancelled requests. The server independently enforces resident scope and all workflow changes. The assistant uses the coordinator API; duplicate suggestions require explicit resident confirmation before linking. The manual form retains a simple faucet duplicate suggestion.

The running API uses live UTC timestamps; test databases retain a controllable demo clock. Resident timestamps display in the browser timezone. Seeded tickets have no scheduled follow-ups until they transition. Staff screens and further chat UI design are separate work.

Visual references: Hirael opening typography and the supplied Ballmac workspace layout; custom resident interface, no template code copied. Document and reference image stay local and ignored. No hosting configured.
