import request from 'supertest';
import { afterEach, expect, test } from 'vitest';
import { createApp } from '../src/app.ts';
import { freshDb } from './helpers.ts';
import { setNow } from '../src/db/clock.ts';
import { needsPromptReview, readVisitPreference } from '../src/workflow/visits.service.ts';
import { availableWindows, firstVisitDay, zonedDay } from '../../shared/visits.ts';

const databases: ReturnType<typeof freshDb>[] = [];
afterEach(() => databases.splice(0).forEach(db => db.close()));
async function setup(description = 'Kitchen cabinet hinge is loose') {
  const db = freshDb(); databases.push(db); setNow(db, '2026-12-04T15:00:00Z');
  const app = createApp(db, { model: null });
  const created = await request(app).post('/api/residents/alex/tickets').send({ description, location: 'Kitchen' });
  expect(created.status).toBe(201);
  return { db, app, id: created.body.id, path: `/api/residents/alex/tickets/${created.body.id}` };
}
const preferred = { date: '2026-12-04', window: 'afternoon', timeZone: 'America/New_York' };

test('local dates and remaining weekday windows respect timezone, midnight, and daylight saving', () => {
  const now = new Date('2026-12-05T01:00:00Z');
  expect(zonedDay(now, 'America/New_York')).toBe('2026-12-04');
  expect(zonedDay(now, 'Asia/Tokyo')).toBe('2026-12-05');
  expect(firstVisitDay(now, 'America/New_York')).toBe('2026-12-07');
  expect(availableWindows('2026-12-04', new Date('2026-12-04T17:00:00Z'), 'America/New_York')).toEqual(['afternoon']);
  expect(availableWindows('2026-12-04', new Date('2026-12-04T22:00:00Z'), 'America/New_York')).toEqual([]);
  expect(availableWindows('2026-07-06', new Date('2026-07-06T16:00:00Z'), 'America/New_York')).toEqual(['afternoon']);
});

test('request saves before availability; preferences persist and are visible to maintenance without booking or changing status', async () => {
  const { app, db, path, id } = await setup();
  expect(readVisitPreference(db, id)).toBeNull();
  const options = await request(app).get(`${path}/visit-options?timeZone=America%2FNew_York`);
  expect(options.body).toMatchObject({ priority: 'routine', today: '2026-12-04' });
  const saved = await request(app).post(`${path}/visit-preference`).send(preferred);
  expect(saved.status).toBe(200);
  expect(saved.body).toMatchObject(preferred);
  const reopened = await request(createApp(db, { model: null })).get(path);
  expect(reopened.body.status).toBe('submitted');
  expect(reopened.body.visitPreference).toMatchObject(preferred);
  const staff = await request(app).get('/api/staff/queues');
  expect(staff.status).toBe(200);
  expect(staff.body.open.find((ticket: { id: string }) => ticket.id === id).visitPreference).toMatchObject(preferred);
  await request(app).post(`${path}/visit-preference`).send(preferred);
  expect((db.prepare("SELECT COUNT(*) AS n FROM events WHERE ticket_id = ? AND type = 'visit_preference_saved'").get(id) as { n: number }).n).toBe(1);

});

test('rejects past dates, weekends, invalid dates, expired windows and invalid timezones', async () => {
  const { app, path, db } = await setup();
  for (const invalid of [{ date: '2026-12-03' }, { date: '2026-12-05' }, { date: '2026-02-30' }, { timeZone: 'Unknown/Zone' }, { window: 'evening' }]) {
    expect((await request(app).post(`${path}/visit-preference`).send({ ...preferred, ...invalid })).status).toBe(400);
  }
  setNow(db, '2026-12-04T17:00:00Z');
  expect((await request(app).post(`${path}/visit-preference`).send({ ...preferred, window: 'morning' })).status).toBe(400);
});

test('backend independently blocks urgent scheduling, other residents, and closed tickets', async () => {
  const urgent = await setup('No heat in my apartment');
  expect((await request(urgent.app).get(urgent.path)).body.visitPriority).toBe('asap');
  expect((await request(urgent.app).post(`${urgent.path}/visit-preference`).send(preferred)).status).toBe(409);
  const normal = await setup();
  expect((await request(normal.app).post(`/api/residents/mina/tickets/${normal.id}/visit-preference`).send(preferred)).status).toBe(404);
  await request(normal.app).post(`${normal.path}/cancel`).send({});
  expect((await request(normal.app).post(`${normal.path}/visit-preference`).send(preferred)).status).toBe(409);
  expect(readVisitPreference(normal.db, normal.id)).toBeNull();
});

test('hazards bypass calendar preferences even when the request has not yet been escalated', async () => {
  const { app, path } = await setup('Water is gushing from a burst pipe');
  expect((await request(app).get(path)).body.visitPriority).toBe('asap');
  expect((await request(app).post(`${path}/visit-preference`).send(preferred)).status).toBe(409);
});

test('AI-created no-heat requests reach manager review even if the provider fails after saving', async () => {
  const db = freshDb(); databases.push(db);
  let calls = 0;
  const app = createApp(db, { model: { name: 'no-heat-test', async complete() {
    if (calls++) throw new Error('Provider failed after saving');
    return { stopReason: 'end_turn', content: [{ type: 'tool_use', id: 'create-heat', name: 'create_ticket', input: {
      title: 'No heat', description: 'No heat in my apartment', location: 'Apartment', category: 'Maintenance',
    } }] };
  } } });
  const result = await request(app).post('/api/residents/alex/assistant/messages').send({ text: 'No heat in my apartment' });
  expect(result.status).toBe(503);
  const tickets = (await request(app).get('/api/residents/alex/tickets')).body;
  expect(tickets).toHaveLength(1);
  expect(tickets[0]).toMatchObject({ visitPriority: 'asap', escalated: true, status: 'submitted' });
  expect(result.body.safetyNotice).toBeNull();
});

test('urgent service loss covers common heating phrases without matching benign mentions', () => {
  for (const report of ['No heat in my apartment', 'The heating stopped working', 'The heat has stopped working', "The heating isn't working", 'No hot water', 'The hot water is off']) {
    expect(needsPromptReview(report), report).toBe(true);
  }
  for (const report of ['No heating issues, only a cabinet hinge', 'No heat problems', 'The heating works fine']) {
    expect(needsPromptReview(report), report).toBe(false);
  }
});
