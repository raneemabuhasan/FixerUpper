import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { expect, test } from 'vitest';
import { ActivityTimeline } from './ActivityTimeline';
import type { ActivityEvent, Ticket } from '../../shared/types';

function render(events: ActivityEvent[]) {
  const ticket: Ticket = { id: 'RES-1', residentId: 'alex', title: 'Leak', description: 'Leak', location: 'Kitchen', category: 'Plumbing',
    status: 'submitted', updatedAt: '2026-12-03T12:00:00Z', nextAction: 'Review', events };
  return renderToStaticMarkup(createElement(MemoryRouter, {}, createElement(ActivityTimeline, { tickets: [ticket] })));
}
const event = (type: string, kind: ActivityEvent['kind'], text: string, at = '2026-12-03T12:00:00Z'): ActivityEvent => ({ type, kind, text, at });

test('new requests use the hammer and maintenance updates use the hard hat', () => {
  const html = render([event('created', 'resident', 'Submitted'), event('worker_update', 'worker', 'Maintenance note')]);
  expect(html).toContain('activity-icon-hammer');
  expect(html).toContain('activity-icon-hard-hat');
});

test('generic system updates do not crowd meaningful events out of the timeline', () => {
  const html = render([event('created', 'resident', 'Original request'), ...Array.from({ length: 5 }, (_, index) =>
    event('system_note', 'system', `Generic note ${index}`, `2026-12-03T13:0${index}:00Z`))]);
  expect(html).toContain('Original request');
  expect(html).not.toContain('Generic note');
});

test('same-issue confirmations stay out of the dashboard while repair confirmation stays visible', () => {
  const html = render([event('created', 'resident', 'Original request'), event('confirmation_requested', 'system', 'Please confirm'),
    event('duplicate_linked', 'resident', 'Repeated resident report'), event('duplicate_linked', 'system', 'Repeated system report')]);
  expect(html).toContain('Original request');
  expect(html).toContain('Needs your confirmation');
  expect(html).toContain('M20 7v5h-5');
  expect(html).not.toContain('Repeated resident report');
  expect(html).not.toContain('Repeated system report');
  expect(html).not.toContain('M10 13a5 5');
});

test('repeated reports do not push the original request out of the latest activity', () => {
  const html = render([event('created', 'resident', 'Original request'), ...Array.from({ length: 5 }, (_, index) =>
    event('duplicate_linked', 'resident', `Repeated report ${index}`, `2026-12-03T13:0${index}:00Z`))]);
  expect(html).toContain('Original request');
  expect(html).not.toContain('Repeated report');
});
