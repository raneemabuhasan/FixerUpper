# Resolve AI coordinator (Developer 3)

Owner: Oluwaseyi Omisore. Code: `server/src/ai/` and `server/src/routes/assistant.ts`. Tests: `server/test/ai.test.ts`.

The model reads the resident's message, asks for missing details, checks for duplicates, and calls tools. Every tool validates its arguments with Zod, then calls Dev 2's workflow services, which validate again and enforce resident scope and status rules. The model never resolves a ticket: there is no tool for it, and Dev 2's services reject any `ai` actor that tries.

## Setup

1. Create a `.env` file in the repo root (it is gitignored, so the key never gets committed). Use one of:
   ```
   # OpenRouter key (sk-or-...). Default model: anthropic/claude-sonnet-5.5
   OPENROUTER_API_KEY=your-openrouter-key

   # Or an Anthropic key. Default model: claude-sonnet-5-5
   ANTHROPIC_API_KEY=your-anthropic-key

   # Optional: override the model, using the provider's model ID
   RESOLVE_AI_MODEL=anthropic/claude-sonnet-5.5
   ```
   OpenRouter wins if both keys are set. OpenRouter is called through its Anthropic-compatible Messages endpoint, so the coordinator code is the same for both.
2. `npm run dev:all`, then check `GET /api/assistant/status` returns `{ "available": true }`.
3. `npm run ai:smoke` checks the coordinator against the real model: duplicate suggestion and confirmation, clarification, a new ticket, a gas hazard, a close attempt, and baseline. It uses a throwaway database, prints PASS or FAIL for each, and shows what the run cost. Expect a few cents.

### Cheaper-model fallback

The main model (Sonnet by default) switches to a cheaper one (Haiku by default) in two cases:

- **Budget running low** (OpenRouter keys only): the server checks the key's remaining budget at most once a minute and uses the cheaper model while it is under `RESOLVE_AI_SWITCH_BELOW_USD` (default `10`). It switches back if the budget is topped up. A failed check never blocks a resident; the current model stays.
- **Main model fails**: a failed call is retried once on the cheaper model. A rejected key (401 or 403) is not retried, since both would fail.

Set `RESOLVE_AI_FALLBACK_MODEL` to pick a different cheaper model, or `off` to turn the fallback off. `GET /api/assistant/status` and each chat response show which model answered.

Without a key the server still runs. The assistant returns `AI_UNAVAILABLE` and the rest of the app works.

`npm run test:server` runs the checks with a scripted model, so tests need no key and give the same result every time.

## Endpoint (for Dev 1)

**`GET /api/assistant/status`**: `{ "available": boolean, "model": string | null }`. Use it to show or hide the chat.

**`POST /api/residents/:residentId/assistant/messages`**

```json
{ "conversationId": "optional, from the last response", "text": "The kitchen faucet is dripping again." }
```

To answer a duplicate question, send the resident's button press instead of text:

```json
{ "conversationId": "…", "decision": { "type": "confirm_duplicate", "ticketId": "RES-101" } }
{ "conversationId": "…", "decision": { "type": "reject_duplicate", "ticketId": "RES-101" } }
```

Optional `"mode": "baseline"` uses the intake-only baseline (see Dev 4 below).

**Response (200)**

```json
{
  "conversationId": "52fdcd30-…",
  "mode": "coordinator",
  "model": "claude-sonnet-5-5",
  "reply": { "message": "Is this the same as your faucet request RES-101?", "intent": "propose_duplicate", "missing": [] },
  "proposedDuplicate": { "ticketId": "RES-101", "title": "Kitchen faucet dripping", "status": "awaiting resident confirmation", "location": "Kitchen sink" },
  "safetyNotice": null,
  "hazards": [],
  "tickets": [],
  "selfHelp": [{ "id": "dripping-faucet", "title": "Dripping faucet", "steps": ["…"], "stopIf": "…", "getHelp": ["…"], "ticketId": null, "checkInAt": null }],
  "toolCalls": [
    { "name": "get_resident_tickets", "args": { "query": "kitchen faucet dripping" }, "success": true,
      "explanation": "Found 3 request(s). Closest match: RES-101 (Kitchen faucet dripping).", "ticketId": null }
  ]
}
```

- `reply.intent` is one of `clarify`, `propose_duplicate`, `ticket_created`, `duplicate_linked`, `escalated`, `info`, `out_of_scope`. `missing` lists `what` and/or `where` when the assistant is asking for them.
- `proposedDuplicate` is set while a yes/no is waiting. Show "Yes, same issue" and "No, different issue" buttons and send the `decision`. Typed text doesn't answer it. If the request closes before the decision arrives, the server rejects the decision without claiming a link succeeded.
- `repairCheck` is set when the resident says a repair maintenance reported did not hold. Show a "No, still an issue" button for that request and send `{ "decision": { "type": "repair_not_fixed", "ticketId": "…" } }`. It does the same as the button on the request page (the resident's own decision, never the AI's), then the AI asks what is new. It clears on the resident's next message.
- `tickets` holds the tickets created, linked or escalated in this turn, in their saved state. Refresh your list from them.
- `selfHelp` holds the while-you-wait guides for this turn (see below). Empty when none apply.
- `toolCalls` is what the AI actually did, with plain-language explanations. Failed calls have `success: false`. The same records are on `GET /residents/:residentId/tickets/:id/tool-outcomes`.
- `safetyNotice`: show it prominently whenever it's not null. The text is fixed, not written by the model:
  - after a successful urgent escalation: Dev 2's "This may be an urgent hazard. A manager has been notified. …"
  - if a hazard was detected but nothing was escalated yet (for example, during an outage): "This may be an urgent hazard. A manager has not been notified yet. …"

**Errors** use Dev 2's shape, `{ "error": { "code", "message" } }`, plus `conversationId`, `safetyNotice`, `hazards`, `tickets` and `toolCalls` so you can show anything that was saved before the failure.

| Code | HTTP | Meaning |
|---|---|---|
| `INVALID_INPUT` | 400 | No text and no decision, or text over 2000 characters |
| `NOT_FOUND` | 404 | Unknown resident |
| `BUSY` | 409 | The last message for this chat is still being answered |
| `INVALID_DECISION` | 409 | A decision about a ticket that wasn't proposed |
| `AI_UNAVAILABLE` | 503 | No key, network error or provider error. Anything already saved stays saved and is included in the error response; retry with the same `conversationId`. |
| `AI_INCOMPLETE` | 503 | The model didn't finish within 8 calls. Anything already saved stays saved. |

Chats, messages, request associations, and sanitized continuation state are stored in SQLite. They survive refreshes, sign-out, and server restarts. Unknown, foreign-resident, and reset conversation IDs return 404 instead of silently starting another chat. Omit `conversationId` to start a new conversation. `POST /api/demo/reset` deletes saved chat history along with demo tickets.

**`GET /api/residents/:residentId/chats`** returns `{ id, title, createdAt, updatedAt, demo }[]`, newest activity first. Titles use the first reported issue, then the first linked request title when available. A blank new-chat draft creates no database row.

**`GET /api/residents/:residentId/chats/:chatId`** adds `messages` (`role`, `text`, `at`), current linked `tickets`, `proposedDuplicate`, `safetyNotice`, `selfHelp`, and `interrupted`. This read does not run model or workflow actions. Closed duplicate suggestions do not return confirmation buttons. Legacy transcript-only chats remain readable and use their visible history when continued. Internal state is never returned to the browser.

The message endpoint also accepts an optional `requestId` (up to 64 characters). The browser generates a UUID for each send attempt. Reusing it returns the saved response without running tools again, including when the first response was lost before the browser learned the conversation ID. Incomplete attempts return 409 and require checking saved requests; they are never replayed automatically. An explicit retry after a failed reply uses a new attempt ID, and the UI offers it only when no mutating tool succeeded. Resident messages are committed before model calls. Workflow tool effects and continuation checkpoints commit together. No provider payloads, prompts, or tool arguments are persisted in chat history or continuation snapshots.

## While-you-wait tips

For common issues, each chat response can include `selfHelp`: up to two pre-written guides with safe things the resident can do until maintenance arrives. The chat shows them under "While you wait".

- **Written by us, not the model.** The guides live in `server/src/ai/selfHelp.ts`. The server picks them by matching the issue text and the filed ticket. The model is told never to write repair steps itself.
- **Guides:** dishwasher not draining, toilet clogged or running, dripping faucet, slow or clogged drain, water leak, sticking cabinet door, heat or AC not working. Each has steps, a "stop and tell us if" line, and where to get help, including 911 for emergencies.
- **Only when it helps.** Tips appear while an issue is being reported (clarifying, duplicate question, ticket filed or linked). They never appear for hazards (only the fixed safety message shows), in baseline mode, or for replies like "it's fixed now".
- **They follow the issue, not the whole chat.** Each response's `selfHelp` is the full set to show now, and it replaces the previous one. When the chat moves on to another issue (a request for it is filed or linked, or the resident starts describing something new), tips for the earlier issue go away. They stay for follow-up answers or "thanks" about the same request. While the chat is still on a request, its tips keep that request's `ticketId`; a new issue of the same kind never reuses it, so **This fixed it** can't close the wrong request. A failed turn leaves the tips as they were.
- **Safe steps only.** No chemicals, electrical, or gas work. A test checks this.

To add a guide, add a rule to `RULES` in `selfHelp.ts` and a case to `server/test/self-help.test.ts`.

### Feedback and "This fixed it"

Each guide in the chat has **Helpful**, **Not helpful**, and **This fixed it** buttons, plus **Don't show me tips**.

- **Ratings** are saved in `self_help_feedback`. Staff can see them at **`/staff/tips`** in the web app: every tip with its helpful, not helpful, and fixed-it counts, how many requests residents closed themselves, check-ins sent, and how many residents turned tips off. The same data is at `GET /api/assistant/self-help/summary` (shape: `SelfHelpSummary` in `shared/assistant.ts`).
- **This fixed it** asks first, then closes the request the assistant filed for that issue in the chat (each `selfHelp` item carries its `ticketId`). The request is **cancelled** with the reason "Fixed it with the while-you-wait tips.", so its record and history stay, and its timeline reads "Resident cancelled the maintenance request: Fixed it with the while-you-wait tips." It is never marked `resolved`, which means a maintenance repair the resident confirmed. If maintenance has already worked on the request (`awaiting resident confirmation`), the server refuses and points the resident to "Yes, resolved". With no request filed yet, it just records the feedback.
- **Don't show me tips** turns tips off for that resident until they turn them back on. A demo reset turns them back on.
- **Check-in:** the first time tips are shown for a request the assistant filed, a reminder is scheduled 24 hours later on the demo clock asking whether the tips fixed it. It is scheduled once per request, shows on the request's timeline, and is dropped automatically if maintenance assigns the request or it closes first. Each `selfHelp` item carries `checkInAt`, the time it is due (or `null`), and the chat shows it.

| Endpoint | Body | Returns |
|---|---|---|
| `GET /api/residents/:residentId/assistant/self-help` | | `{ enabled }` |
| `POST /api/residents/:residentId/assistant/self-help/preference` | `{ enabled }` | `{ enabled }` |
| `POST /api/residents/:residentId/assistant/self-help/feedback` | `{ guideId, rating: "helpful" \| "not_helpful" \| "fixed_it", ticketId? }` | `{ recorded: true, ticket }`, where `ticket` is the closed request or `null` |

## Follow-up questions after a duplicate

When a resident presses "Yes, same issue", the AI links the report and, in the same reply, asks a follow-up question about that request. It asks one question per turn, at most two, and stops after three turns or once it has an answer. What it asks depends on the request's status:

- **Maintenance reported a repair** (`awaiting resident confirmation`): "Did the repair not hold, or was it never fixed?" If the resident says it is still a problem, the reply has intent `repair_not_fixed` and the chat shows the **No, still an issue** button (`repairCheck`). Pressing it reopens the request as the resident, the same as on the request page, and the AI then asks what is new.
- **Not fixed yet** (`submitted`, `assigned`, `awaiting update`): "Has it gotten worse, and what is new?" The answer is saved to the request's timeline with `add_resident_update` (shows as "Resident update: …"). If the resident says it is getting worse, the request is also flagged to the manager.

If the model forgets to ask, the safety net that links the report asks the right first question itself. Replies never show request numbers, only titles and locations.

## Tools

| Tool | Calls (Dev 2) | Extra guard |
|---|---|---|
| `get_resident_tickets` | `listTicketsForResidentView` | Ranks open tickets by word overlap with `query` |
| `create_ticket` | `createTicket` with actor `ai` | Blocked while a duplicate question is open; blocks the same issue twice in one chat |
| `add_resident_update` | New `resident_update` timeline event; `routeToManager` when `gettingWorse` | The resident's own open request only; closed requests refused |
| `link_confirmed_duplicate` | `linkDuplicate` | Only works for the ticket the resident just pressed "Yes" on; stores the resident's issue description and clarification answers |
| `schedule_follow_up` | `scheduleFollowUp` | |
| `send_simulated_follow_up` | `sendSimulatedFollowUp` | |
| `route_to_manager` | `routeToManager` | |

The model ends each turn by calling `reply_to_resident`, a structured reply checked with Zod. It isn't a workflow action. A proposed duplicate must be one of the resident's own open tickets and not one they already said no to.

Every action call is logged with `recordToolOutcome`: tool name, arguments, success, and explanation. A call about another resident's ticket fails as not found, and its log entry isn't attached to that ticket.

## Safety nets

These run in code, so they work even when the model doesn't follow instructions:

- **Failures stay failures.** A reply sent in the same batch as a failed tool call is thrown away, and the model answers again with the failure in view.
- **Resident's "Yes" is honored.** If the resident confirms a duplicate and the model doesn't link it, the coordinator links it.
- **Hazards always escalate.** A keyword check (gas, carbon monoxide, fire or smoke, sparks or exposed wires, flooding, ceiling collapse) runs before the model. Hazard context survives clarification. If a hazard ticket is filed or a duplicate linked but not escalated as urgent, the coordinator escalates it, including when the provider fails after saving.
- **No hidden reasoning.** Only the `reply_to_resident` message (or plain text, if the model skips that tool) is shown. Hidden reasoning is never sent.

## For Dev 4: baseline and evaluation

### Running the 12 scenarios

`npm run ai:eval` runs all 12 scenarios against the real model in both coordinator and baseline mode, each on a fresh copy of the demo data (your local data is not touched). It prints PASS or FAIL per scenario and writes `eval-results/<time>/results.csv` (one row per scenario and mode, for the results sheet) and `summary.md` (totals, the comparison table, and full transcripts).

- Options: `npm run ai:eval -- --mode coordinator` (or `baseline`), `npm run ai:eval -- --only 3,5`.
- The scenarios live in `server/src/ai/eval/scenarios.ts`, one per category in the plan: new request, clarification, duplicate handling, separate issues, unrelated issues, worker claims without resident approval, unsuccessful repair, inspected-only visit, no resident response, contradictory updates, safety escalation, and model errors. Edit the messages or expectations there.
- A simulated resident answers duplicate questions: "Yes, same issue" only for the request the scenario expects, "No" for anything else.
- Measured per run: false resolutions, extra requests (duplicates), missing requests (merged issues), missed clarifications, wrong duplicate suggestions, failures shown as success, hazards not escalated, outage recovery, and reminder count.
- A full run is roughly 60 to 100 model calls. `eval-results/` is ignored by Git.


- **Baseline**: send `"mode": "baseline"`. The model gets only `create_ticket` and files a ticket from every maintenance message. It doesn't ask questions, check for duplicates or escalate. Use it for the baseline comparison across the 12 scenarios.
- **Scenario coverage**: `server/test/ai.test.ts` has a scripted version of each AI behavior: intake, clarification, duplicate proposal, yes and no decisions, the model linking on its own guess, tool failures, unknown tools such as a resolve attempt, another resident's ticket, outages before and after a save, hazards, baseline, and reset. The scripted outputs there show the exact shapes the real model produces.
- **Count for the results sheet**:
  - false resolutions (target 0)
  - duplicate tickets created
  - missed clarifications
  - wrong duplicate proposals
  - failed tool calls shown as success (target 0)

## Resident chat integration

The Report issue screen checks `/api/assistant/status` and provides the conversation UI when available. New requests use the assistant exclusively; without a model, the composer is disabled and an unavailable notice is shown. The browser sends only coordinator messages and explicit duplicate decisions; baseline mode remains an evaluation API option.

The main resident navigation has a collapsible Recent chats section, available from all resident screens. The whole navigation can collapse offscreen on desktop and opens as a modal drawer on smaller screens. Resolve branding stays at the top. The sidebar footer contains Resident workspace controls: the resident name and unit open the account menu (including Sign out), and a separate labeled Appearance toggle changes light/dark mode. Appearance is not duplicated in the account menu. Chats are grouped under Today, Yesterday, and Earlier using the browser timezone. Selecting a chat restores its transcript, current saved-request cards, tips, and any still-valid duplicate question. The `chat` URL query parameter restores the selected conversation after refresh. New request opens a fresh conversation in the same layout; unsent text is not saved. Resident switching clears the mounted workspace and loads only the selected resident's history.

The browser displays fixed safety notices and tool outcomes, including partial work returned with errors, and refreshes tickets after every turn. Errors with saved ticket changes are not offered as a retry. A transport failure may have saved work: check requests before resubmitting. Repair approval/rejection remains on the request detail screen. Further chat visual design is intentionally separate.

## Temporary scripted demo

Without a configured model, choose **New request → Try scripted demo**. Enter an issue (at least three characters), then a location (2–200 characters). Scripted replies call the real coordinator and SQLite ticket tools: the resulting request is actually saved for maintenance review. Follow the saved-request link to track it. Use **New request** for each issue; **Exit demo** returns to live assistant availability checks. No API key or provider calls are used.

The demo is basic intake, not natural-language AI or duplicate matching. Existing live-AI duplicate checks and safety handling remain in the coordinator. Demo chats and their continuation state are saved in SQLite separately from live chats and survive restarts. The demo reset clears both conversation histories.

The existing message endpoint accepts optional `demo: true` to select the isolated demo conversation store and `DemoModel`. Omitting it preserves live-model behavior. To remove this temporary mode later, remove that selector/store, the demo provider and test, the shared flag, and the UI demo controls.
