# Resolve
Resident-facing maintenance demo. React + TypeScript + Vite.

## Start
Use Node.js 24 (`nvm use`), then run `npm ci` and `npm run dev:all`. Open the Vite URL printed in the terminal. The API runs on `http://127.0.0.1:3001`; Vite proxies `/api` to it.

`npm run build` checks frontend and backend TypeScript and builds the frontend to `dist`. Run both `npm test` and `npm run test:server` to check the shared confirmation rules and backend workflow. CI runs all three checks.

`npm run dev` starts only the frontend. `npm run dev:server` starts only the API and creates a seeded SQLite database on first start. See [server/README.md](server/README.md) and [docs/API.md](docs/API.md).

## Demo
Landing → Sign in → Mina, Unit 204 → Review repair. Rejecting keeps the original request open; confirming resolves it. Report a faucet issue to explore scripted clarification and duplicate confirmation. Alex starts with an empty workspace.

The resident UI currently uses a browser-local mock; it is not yet connected to the Express + SQLite backend. Starting both services does not synchronize their data. There is no real authentication or model integration. Tickets persist in localStorage; resident selection and intro state use sessionStorage. Clear browser storage to reset. Invalid stored JSON displays a recoverable load error; clearing local storage restores seeds.

## Handoff
`web/src/api.ts` is the asynchronous adapter boundary. Replace its implementation with Dev 2's agreed endpoints. `shared` holds initial types and confirmation logic. Dev 3 replaces scripted intake. The backend enforces resident scope and confirmation rules independently; browser checks are not security. Backend follow-ups and escalation use a simulated clock advanced through the API; waiting in real time does not advance it. Seeded tickets have no scheduled follow-ups until they transition. Staff screens, resident API integration and real AI tools are subsequent team work.

Visual references: Hirael opening typography and the supplied Ballmac workspace layout; custom resident interface, no template code copied. Document and reference image stay local and ignored. No hosting configured.
