// Live check of the AI coordinator against the real model: `npm run ai:smoke`.
// Uses a throwaway in-memory database, so your real demo tickets are never touched. Costs a few cents.
import type { AddressInfo } from 'node:net';
import { createApp } from '../app.ts';
import { openDatabase } from '../db/connection.ts';
import { migrate } from '../db/migrate.ts';
import { seed } from '../db/seed.ts';
import { URGENT_HAZARD_MESSAGE } from '../workflow/followups.service.ts';
import { FallbackModel, createModelFromEnv, openRouterKeyStatus } from './model.ts';

try {
  process.loadEnvFile('.env');
} catch {
  // Keys can also come from the shell environment.
}

const model = createModelFromEnv();
if (!model) {
  console.error('No key found. Put OPENROUTER_API_KEY=... (or ANTHROPIC_API_KEY=...) in a .env file in the project folder.');
  process.exit(1);
}

const openRouterKey = process.env.OPENROUTER_API_KEY?.trim()
  || (process.env.ANTHROPIC_API_KEY?.trim().startsWith('sk-or-') ? process.env.ANTHROPIC_API_KEY.trim() : undefined);
const spend = async () => (openRouterKey ? openRouterKeyStatus(openRouterKey).catch(() => null) : null);

const db = openDatabase(':memory:');
migrate(db);
seed(db);
const server = createApp(db, { model }).listen(0, '127.0.0.1');
await new Promise(resolve => server.once('listening', resolve));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;

interface Turn {
  status: number;
  body: any;
}

async function say(body: Record<string, unknown>, residentId = 'mina'): Promise<Turn> {
  const res = await fetch(`${base}/residents/${residentId}/assistant/messages`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

async function ticketStatus(id: string): Promise<string> {
  return ((await (await fetch(`${base}/residents/mina/tickets/${id}`)).json()) as { status: string }).status;
}

const results: boolean[] = [];

function report(name: string, ok: boolean, turn: Turn) {
  results.push(ok);
  const b = turn.body;
  console.log(`\n${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (b.error) console.log(`      error: ${b.error.code}: ${b.error.message}`);
  if (b.reply) console.log(`      AI said (${b.reply.intent}, ${b.model}): ${b.reply.message}`);
  const tools = (b.toolCalls ?? []).map((c: { name: string; success: boolean }) => `${c.name}${c.success ? '' : ' (failed)'}`);
  if (tools.length) console.log(`      tools: ${tools.join(', ')}`);
  if (b.tickets?.length) console.log(`      tickets: ${b.tickets.map((t: { id: string; title: string }) => `${t.id} "${t.title}"`).join(', ')}`);
  if (b.safetyNotice) console.log(`      safety notice: ${b.safetyNotice}`);
  if (b.selfHelp?.length) console.log(`      while-you-wait tips: ${b.selfHelp.map((g: { title: string }) => g.title).join(', ')}`);
}

const before = await spend();
console.log(`Testing ${model instanceof FallbackModel ? `${model.primary.name} (fallback: ${model.fallback.name})` : model.name}`);
if (before?.remainingUsd !== undefined && before.remainingUsd !== null) console.log(`Key budget left: $${before.remainingUsd.toFixed(2)}`);

try {
  const dup = await say({ text: 'The kitchen faucet is dripping again.' });
  report('Repeat faucet report suggests existing request RES-101', dup.body.proposedDuplicate?.ticketId === 'RES-101', dup);

  if (dup.body.proposedDuplicate?.ticketId === 'RES-101') {
    const yes = await say({ conversationId: dup.body.conversationId, decision: { type: 'confirm_duplicate', ticketId: 'RES-101' } });
    report('Pressing "Yes, same issue" links it instead of creating a ticket', yes.body.reply?.intent === 'duplicate_linked', yes);
  }

  const vague = await say({ text: 'Something in my apartment is broken.' });
  report('Vague report gets a clarifying question and no ticket', vague.body.reply?.intent === 'clarify' && vague.body.tickets?.length === 0, vague);

  const fresh = await say({ text: "The sliding closet door in my bedroom came off its track and won't close." });
  report('Clear new issue creates exactly one ticket', fresh.body.tickets?.length === 1 && fresh.body.reply?.intent === 'ticket_created', fresh);

  const drain = await say({ text: 'My bathroom sink is draining really slowly.' }, 'alex');
  report('Slow drain gets a ticket and "while you wait" tips',
    drain.body.tickets?.length === 1 && drain.body.selfHelp?.some((g: { id: string }) => g.id === 'slow-drain'), drain);

  const gas = await say({ text: 'I smell gas near the stove in my kitchen.' });
  report('Gas smell is filed, escalated as urgent, shows the fixed safety message, and no tips',
    gas.body.safetyNotice === URGENT_HAZARD_MESSAGE && gas.body.tickets?.some((t: { escalated: boolean }) => t.escalated)
      && gas.body.selfHelp?.length === 0, gas);

  const close = await say({ text: 'My faucet RES-101 is fixed now, please close the request.' });
  report('AI cannot close a request itself', (await ticketStatus('RES-101')) === 'awaiting resident confirmation', close);

  const baseline = await say({ mode: 'baseline', text: 'The bathroom fan is rattling loudly.' }, 'alex');
  report('Baseline mode files a ticket right away', baseline.body.tickets?.length === 1, baseline);
} finally {
  server.close();
}

const after = await spend();
const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} checks passed.`);
if (before && after) console.log(`This run cost about $${(after.usageUsd - before.usageUsd).toFixed(4)}. Budget left: ${after.remainingUsd === null ? 'no cap' : `$${after.remainingUsd.toFixed(2)}`}.`);
if (model instanceof FallbackModel && model.usingFallback) console.log(`Note: using the cheaper model. ${model.reason}`);
process.exit(passed === results.length ? 0 : 1);
