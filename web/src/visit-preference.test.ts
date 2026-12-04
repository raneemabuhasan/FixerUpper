import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { VisitPreferenceCard, VisitPreferenceDetails } from './VisitPreference';
import type { Ticket } from '../../shared/types';

const ticket: Ticket = { id: 'RES-1', residentId: 'alex', title: 'Cabinet hinge', description: 'Loose hinge', location: 'Kitchen', category: 'Maintenance', status: 'submitted', updatedAt: '2026-12-04T15:00:00Z', nextAction: 'Review', events: [], visitPriority: 'routine' };
const props = { ticket, residentId: 'alex', disabled: false, async onSaved() {} };

test('routine chat requests offer optional availability without claiming an appointment', () => {
  const html = renderToStaticMarkup(createElement(VisitPreferenceCard, props));
  expect(html).toContain('Preferred visit time');
  expect(html).toContain('Your request is already saved; you can choose later.');
  expect(html).toContain('Please select your date and time preference');
  expect(html).toContain('<dialog');
  expect(html).toContain('aria-labelledby=');
});

test('urgent requests bypass the calendar and closed requests do not offer scheduling', () => {
  const urgent = renderToStaticMarkup(createElement(VisitPreferenceCard, { ...props, ticket: { ...ticket, visitPriority: 'asap' } }));
  expect(urgent).toContain('Prompt maintenance review needed');
  expect(urgent).not.toContain('<dialog');
  expect(urgent).not.toContain('Please select your date and time preference');
  expect(renderToStaticMarkup(createElement(VisitPreferenceCard, { ...props, ticket: { ...ticket, status: 'resolved' } }))).toBe('');
});

test('saved preferences retain their calendar date regardless of the viewers timezone', () => {
  const html = renderToStaticMarkup(createElement(VisitPreferenceDetails, { preference: { date: '2026-12-04', window: 'afternoon', timeZone: 'America/New_York', savedAt: '2026-12-04T15:00:00Z' } }));
  expect(html).toContain('Friday');
  expect(html).toContain('December 4, 2026');
  expect(html).toContain('America/New_York');
  expect(html).toContain('Maintenance will confirm the visit.');
});

test('inline chat controls use the calendar button without repeated card headings', () => {
  const html = renderToStaticMarkup(createElement(VisitPreferenceCard, { ...props, inline: true, ticket: {
    ...ticket, visitPreference: { date: '2026-12-07', window: 'afternoon', timeZone: 'America/New_York', savedAt: '2026-12-04T15:00:00Z' },
  } }));
  expect(html).toContain('visit-preference-inline');
  expect(html).not.toContain('class="visit-preference-card"');
  expect(html).not.toContain('<h3');
  expect(html).toContain('Change date and time preference');
  expect(html).not.toContain('America/New_York');
  expect(html).not.toContain('This is a preference, not an appointment.');
  expect(html.match(/Maintenance will confirm the visit\./g)).toHaveLength(1);
  expect(html).toContain('M4 7C4 5.89543');
});
