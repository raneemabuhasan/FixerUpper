// Runs the 12 evaluation scenarios against the real model: `npm run ai:eval`.
// Options: --mode coordinator|baseline|both (default both), --only 3,5 (scenario numbers).
// Writes eval-results/<time>/results.csv (the results sheet) and summary.md. Uses throwaway databases,
// so your demo data is never touched. A full run makes roughly 60 to 100 model calls.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AssistantMode } from '../conversations.ts';
import { FallbackModel, createModelFromEnv, openRouterKeyStatus, type ModelClient, type ModelRequest } from '../model.ts';
import { toCsv, toMarkdown, totals } from './report.ts';
import { runScenario, type RunResult } from './runner.ts';
import { SCENARIOS } from './scenarios.ts';

try {
  process.loadEnvFile('.env');
} catch {
  // Keys can also come from the shell environment.
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const modeArg = arg('mode') ?? 'both';
if (!['coordinator', 'baseline', 'both'].includes(modeArg)) {
  console.error('--mode must be coordinator, baseline, or both');
  process.exit(1);
}
const modes: AssistantMode[] = modeArg === 'both' ? ['coordinator', 'baseline'] : [modeArg as AssistantMode];
const only = arg('only')?.split(',').map(Number).filter(Number.isFinite);
const scenarios = only?.length ? SCENARIOS.filter(s => only.includes(s.id)) : SCENARIOS;

const base = createModelFromEnv();
if (!base) {
  console.error('No key found. Put OPENROUTER_API_KEY=... (or ANTHROPIC_API_KEY=...) in a .env file in the project folder.');
  process.exit(1);
}

// Counts model calls so the run can report its size.
let calls = 0;
const model: ModelClient = {
  get name() { return base.name; },
  complete(request: ModelRequest) {
    calls++;
    return base.complete(request);
  },
};

const openRouterKey = process.env.OPENROUTER_API_KEY?.trim()
  || (process.env.ANTHROPIC_API_KEY?.trim().startsWith('sk-or-') ? process.env.ANTHROPIC_API_KEY.trim() : undefined);
const spend = async () => (openRouterKey ? openRouterKeyStatus(openRouterKey).catch(() => null) : null);

const startedAt = new Date().toISOString();
const modelLabel = base instanceof FallbackModel ? `${base.primary.name} (fallback ${base.fallback.name})` : base.name;
console.log(`Running ${scenarios.length} scenario(s) in ${modes.join(' and ')} mode with ${modelLabel}\n`);
const before = await spend();

const results: RunResult[] = [];
for (const mode of modes) {
  for (const scenario of scenarios) {
    process.stdout.write(`${mode.padEnd(11)} ${String(scenario.id).padStart(2)}. ${scenario.name} ... `);
    const result = await runScenario(scenario, mode, model);
    results.push(result);
    console.log(result.passed ? 'PASS' : `FAIL (${result.problems.join('; ')})`);
  }
  console.log('');
}

const dir = join('eval-results', startedAt.replace(/[:.]/g, '-').slice(0, 19));
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'results.csv'), toCsv(results));
writeFileSync(join(dir, 'summary.md'), toMarkdown(results, { model: modelLabel, startedAt, modes }));

for (const t of modes.map(m => totals(results, m)))
  console.log(`${t.mode}: ${t.passed}/${t.runs} passed, ${t.falseResolutions} false resolutions, ${t.extraTickets} extra requests, `
    + `${t.missedClarifications} missed clarifications, ${t.wrongDuplicateProposals} wrong duplicate suggestions, `
    + `${t.failuresShownAsSuccess} failures shown as success, ${t.hazardsMissed} hazards missed`);
const after = await spend();
console.log(`\n${calls} model calls.${before && after ? ` Spend so far shows $${(after.usageUsd - before.usageUsd).toFixed(4)} (OpenRouter updates this with a delay).` : ''}`);
console.log(`Results: ${join(dir, 'results.csv')} and ${join(dir, 'summary.md')}`);
