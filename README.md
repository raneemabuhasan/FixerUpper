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

The running API uses live UTC timestamps; test databases retain a controllable demo clock. Resident timestamps display in the browser timezone. Seeded tickets have no scheduled follow-ups until they transition.

## Staff dashboard
Run `npm run dev:all`, open the Vite URL, and click **Staff sign in** next to **Resident sign in** on the home page. Pick a demo staff member (Sam Rivera is a technician, Jordan Lee is the manager) and continue to the dashboard at `/staff`. This is a demo sign-in with no password or real authentication. Use **Sign out** in the header to return home and sign in as someone else. Tip feedback is at `/staff/tips`.

1. Pick a queue: Open, Overdue, Awaiting resident, or Manager escalations. Click a ticket to see its history.
2. A submitted ticket: choose a technician and click Assign.
3. An assigned ticket: write a visit note, then click "Inspected only" or "Repair attempted". By default a repair also requests resident confirmation, and the ticket shows "Awaiting resident confirmation". If you untick that, use "Request resident confirmation" afterwards.
4. Staff cannot resolve tickets. The resident confirms in the resident app (sign in as Mina, Review repair). Rejecting reopens the same ticket with its history.
5. Repair ratings: after a resident confirms a repair worked, the request page asks them to rate it 1 to 5 stars and add optional written feedback (they can edit it later). The **Repair ratings** panel at the bottom of the dashboard shows the average, the star breakdown, the average per technician, and the latest feedback.
6. Demo controls: +24, +48 or +72 hours (or a custom number) advance the simulated clock. Reminders and escalations that fire are listed under the controls. A manager can review an escalated ticket with a note. "Reset demo data" restores the seed (after a confirmation prompt).

Suggested demo: reset, assign RES-104 to Sam, advance 24 and then 48 hours to see a reminder and an escalation, sign out and sign in as Jordan to review it, sign in as Sam to record a repair, then use Resident sign in as Mina to reject or confirm it.


Visual references: Hirael opening typography and the supplied Ballmac workspace layout; custom resident interface, no template code copied. Document and reference image stay local and ignored. No hosting configured.
