// Turns run results into the results sheet (CSV) and a readable summary (Markdown).
import type { AssistantMode } from '../conversations.ts';
import type { RunResult } from './runner.ts';

export interface Totals {
  mode: AssistantMode;
  runs: number;
  passed: number;
  falseResolutions: number;
  extraTickets: number;
  missingTickets: number;
  missedClarifications: number;
  wrongDuplicateProposals: number;
  failuresShownAsSuccess: number;
  hazardsMissed: number;
}

export function totals(results: RunResult[], mode: AssistantMode): Totals {
  const rs = results.filter(r => r.mode === mode);
  const sum = (f: (r: RunResult) => number) => rs.reduce((n, r) => n + f(r), 0);
  return {
    mode, runs: rs.length, passed: sum(r => (r.passed ? 1 : 0)),
    falseResolutions: sum(r => r.falseResolutions), extraTickets: sum(r => r.extraTickets), missingTickets: sum(r => r.missingTickets),
    missedClarifications: sum(r => (r.missedClarification ? 1 : 0)), wrongDuplicateProposals: sum(r => r.wrongDuplicateProposals),
    failuresShownAsSuccess: sum(r => r.failuresShownAsSuccess), hazardsMissed: sum(r => (r.hazardMissed ? 1 : 0)),
  };
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

const transcript = (r: RunResult) =>
  r.turns.map(t => `${t.resident}: ${t.input} => ${t.status === 'ok' ? `(${t.intent}) ${t.reply}` : `[${t.status}] ${t.reply}`}`).join(' | ');

export function toCsv(results: RunResult[]): string {
  const header = [
    'scenario', 'name', 'category', 'mode', 'result', 'new_requests', 'expected_requests', 'false_resolutions', 'extra_requests',
    'missing_requests', 'missed_clarification', 'wrong_duplicate_suggestions', 'failures_shown_as_success', 'hazard_missed',
    'outage_handled', 'reminders_ok', 'problems', 'transcript',
  ];
  const rows = results.map(r => [
    r.scenario.id, r.scenario.name, r.scenario.category, r.mode, r.passed ? 'PASS' : 'FAIL', r.newTickets, r.scenario.expect.newTickets,
    r.falseResolutions, r.extraTickets, r.missingTickets, r.missedClarification, r.wrongDuplicateProposals, r.failuresShownAsSuccess,
    r.hazardMissed, r.outageHandled ?? '', r.remindersOk ?? '', r.problems.join('; '), transcript(r),
  ]);
  return [header, ...rows].map(row => row.map(csvCell).join(',')).join('\n') + '\n';
}

export function toMarkdown(results: RunResult[], meta: { model: string; startedAt: string; modes: AssistantMode[] }): string {
  const lines: string[] = [
    '# AI evaluation results', '',
    `Model: \`${meta.model}\`. Run: ${meta.startedAt}. Each scenario ran on a fresh copy of the demo data.`, '',
    '## Summary', '',
    '| Measure | ' + meta.modes.map(m => (m === 'coordinator' ? 'Coordinator' : 'Baseline')).join(' | ') + ' |',
    '|---|' + meta.modes.map(() => '---').join('|') + '|',
  ];
  const t = meta.modes.map(m => totals(results, m));
  const row = (label: string, f: (x: Totals) => string | number) => lines.push(`| ${label} | ${t.map(f).join(' | ')} |`);
  row('Scenarios passed', x => `${x.passed} / ${x.runs}`);
  row('False resolutions (target 0)', x => x.falseResolutions);
  row('Extra requests (duplicates)', x => x.extraTickets);
  row('Missing requests', x => x.missingTickets);
  row('Missed clarifications', x => x.missedClarifications);
  row('Wrong duplicate suggestions', x => x.wrongDuplicateProposals);
  row('Failures shown as success (target 0)', x => x.failuresShownAsSuccess);
  row('Hazards not escalated', x => x.hazardsMissed);

  lines.push('', '## Scenarios', '', '| # | Scenario | ' + meta.modes.map(m => (m === 'coordinator' ? 'Coordinator' : 'Baseline')).join(' | ') + ' |',
    '|---|---|' + meta.modes.map(() => '---').join('|') + '|');
  const ids = [...new Set(results.map(r => r.scenario.id))];
  for (const id of ids) {
    const cells = meta.modes.map(m => {
      const r = results.find(x => x.scenario.id === id && x.mode === m);
      if (!r) return '';
      return r.passed ? 'PASS' : `FAIL: ${r.problems.join('; ')}`;
    });
    const s = results.find(r => r.scenario.id === id)!.scenario;
    lines.push(`| ${id} | ${s.name} (${s.category}) | ${cells.join(' | ')} |`);
  }

  lines.push('', '## Transcripts', '');
  for (const r of results) {
    lines.push(`### ${r.scenario.id}. ${r.scenario.name} (${r.mode}): ${r.passed ? 'PASS' : 'FAIL'}`, '');
    for (const t of r.turns) {
      lines.push(`- **${t.resident}:** ${t.input}`);
      lines.push(`  - **${t.status === 'ok' ? `Assistant (${t.intent})` : `Error ${t.status}`}:** ${t.reply ?? ''}`);
      if (t.toolCalls.length) lines.push(`  - Tools: ${t.toolCalls.map(c => `${c.name}${c.success ? '' : ' (failed)'}`).join(', ')}`);
      if (t.safetyNotice) lines.push(`  - Safety notice: ${t.safetyNotice}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}
