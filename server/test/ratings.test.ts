// Dev 3: residents rate a finished repair (stars plus optional written feedback); staff see a summary.
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import type { DB } from '../src/db/connection.ts';
import { resetDatabase } from '../src/db/reset.ts';
import { eventTypes, freshDb } from './helpers.ts';

let db: DB;
let app: ReturnType<typeof createApp>;
beforeEach(() => {
  db = freshDb();
  app = createApp(db, { model: null });
});

const rate = (residentId: string, id: string, body: unknown) =>
  request(app).post(`/api/residents/${residentId}/tickets/${id}/rating`).send(body as object);
const summary = async () => (await request(app).get('/api/staff/ratings')).body;

// RES-101 is seeded as "awaiting resident confirmation" for Mina, repaired by Sam. Confirming it resolves it.
async function resolve(id = 'RES-101', residentId = 'mina') {
  const res = await request(app).post(`/api/residents/${residentId}/tickets/${id}/confirm`).send({ resolved: true });
  expect(res.body.status).toBe('resolved');
}

describe('rating a repair', () => {
  it('saves stars and feedback on a resolved request, and shows them on the request and its timeline', async () => {
    await resolve();
    const res = await rate('mina', 'RES-101', { stars: 4, feedback: '  Quick fix, but left a mess.  ' });
    expect(res.status).toBe(200);
    expect(res.body.rating).toMatchObject({ stars: 4, feedback: 'Quick fix, but left a mess.' });
    expect(res.body.status).toBe('resolved');
    const ticket = (await request(app).get('/api/residents/mina/tickets/RES-101')).body;
    expect(ticket.rating).toMatchObject({ stars: 4, feedback: 'Quick fix, but left a mess.' });
    expect(eventTypes(db, 'RES-101').at(-1)).toBe('repair_rated');
    expect(ticket.events.at(-1)).toMatchObject({
      kind: 'resident', actorType: 'resident', actorId: 'mina',
      text: 'Resident rated the repair: 4 out of 5 stars. Feedback: Quick fix, but left a mess.',
    });
  });

  it('makes feedback optional, and treats blank feedback as none', async () => {
    await resolve();
    const res = await rate('mina', 'RES-101', { stars: 5, feedback: '   ' });
    expect(res.status).toBe(200);
    expect(res.body.rating).toMatchObject({ stars: 5, feedback: null });
    expect(res.body.events.at(-1).text).toBe('Resident rated the repair: 5 out of 5 stars.');
    expect((await rate('mina', 'RES-101', { stars: 1 })).body.events.at(-1).text).toBe('Resident updated their rating: 1 out of 5 star.');
  });

  it('lets the resident change their rating, keeping one rating per request', async () => {
    await resolve();
    await rate('mina', 'RES-101', { stars: 2, feedback: 'Still a bit loose.' });
    const res = await rate('mina', 'RES-101', { stars: 4, feedback: 'They came back and tightened it.' });
    expect(res.body.rating).toMatchObject({ stars: 4, feedback: 'They came back and tightened it.' });
    expect(res.body.events.at(-1).text).toContain('Resident updated their rating: 4 out of 5 stars.');
    expect((db.prepare('SELECT COUNT(*) AS n FROM job_ratings').get() as { n: number }).n).toBe(1);
    expect((await summary()).count).toBe(1);
  });

  it('is only allowed once the resident confirmed the repair worked', async () => {
    const open = await rate('mina', 'RES-101', { stars: 5 });
    expect(open.status).toBe(409);
    expect(open.body.error.message).toBe('You can rate a repair once you have confirmed it is fixed.');
    await request(app).post('/api/residents/mina/tickets/RES-102/cancel').send({});
    expect((await rate('mina', 'RES-102', { stars: 3 })).status).toBe(409);
    expect((db.prepare('SELECT COUNT(*) AS n FROM job_ratings').get() as { n: number }).n).toBe(0);
  });

  it("cannot rate another resident's request", async () => {
    await resolve();
    const res = await rate('alex', 'RES-101', { stars: 1, feedback: 'not mine' });
    expect(res.status).toBe(404);
    expect((await request(app).get('/api/residents/mina/tickets/RES-101')).body.rating).toBeNull();
  });

  it.each([
    [{}],
    [{ stars: 0 }],
    [{ stars: 6 }],
    [{ stars: 3.5 }],
    [{ stars: '5' }],
    [{ stars: 4, feedback: 'x'.repeat(1001) }],
  ])('rejects bad input %j', async body => {
    await resolve();
    const res = await rate('mina', 'RES-101', body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_INPUT');
  });

  it('removes the written feedback when an edit leaves it blank', async () => {
    await resolve();
    await rate('mina', 'RES-101', { stars: 3, feedback: 'Okay.' });
    const res = await rate('mina', 'RES-101', { stars: 3, feedback: '' });
    expect(res.body.rating).toMatchObject({ stars: 3, feedback: null });
    expect((await summary()).recent[0].feedback).toBeNull();
  });

  it('returns 404 for a request or resident that does not exist, and 400 for a malformed body', async () => {
    expect((await rate('mina', 'RES-999', { stars: 4 })).status).toBe(404);
    expect((await rate('nobody', 'RES-101', { stars: 4 })).status).toBe(404);
    const bad = await request(app).post('/api/residents/mina/tickets/RES-101/rating').set('Content-Type', 'application/json').send('{"stars":');
    expect(bad.status).toBe(400);
    expect((await rate('mina', 'RES-101', [5])).status).toBe(400);
  });

  it('keeps the feedback exactly as written, including quotes and markup', async () => {
    await resolve();
    const text = 'He said "done" <b>twice</b> & left.';
    expect((await rate('mina', 'RES-101', { stars: 2, feedback: text })).body.rating.feedback).toBe(text);
  });

  it('leaves the request otherwise unchanged', async () => {
    await resolve();
    const before = (await request(app).get('/api/residents/mina/tickets/RES-101')).body;
    const after = (await rate('mina', 'RES-101', { stars: 5 })).body;
    expect({ ...after, events: undefined, rating: undefined }).toEqual({ ...before, events: undefined, rating: undefined });
  });

  it('starts with no rating on every request', async () => {
    const list = (await request(app).get('/api/residents/mina/tickets')).body as { rating: unknown }[];
    expect(list.length).toBeGreaterThan(0);
    expect(list.every(t => t.rating === null)).toBe(true);
  });
});

describe('staff ratings summary', () => {
  it('is empty before anything is rated', async () => {
    expect(await summary()).toEqual({ count: 0, average: null, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }, byTechnician: [], recent: [] });
  });

  it('shows the average, the star breakdown, per-technician averages and the latest feedback', async () => {
    await resolve();
    await rate('mina', 'RES-101', { stars: 4, feedback: 'Good job.' });

    // A second resolved job, done by Sam too: Alex files, Sam repairs, Alex confirms.
    const created = (await request(app).post('/api/residents/alex/tickets').send({ description: 'Bathroom fan is loud', location: 'Bathroom' })).body;
    await request(app).post(`/api/staff/tickets/${created.id}/assign`).send({ staffId: 'mgr-jordan', assigneeId: 'tech-sam' });
    await request(app).post(`/api/staff/tickets/${created.id}/repair`).send({ staffId: 'tech-sam', note: 'Replaced the fan motor.' });
    await request(app).post(`/api/staff/tickets/${created.id}/request-confirmation`).send({ staffId: 'tech-sam' });
    await resolve(created.id, 'alex');
    await rate('alex', created.id, { stars: 1 });

    const s = await summary();
    expect(s.count).toBe(2);
    expect(s.average).toBe(2.5);
    expect(s.distribution).toEqual({ 1: 1, 2: 0, 3: 0, 4: 1, 5: 0 });
    expect(s.byTechnician).toEqual([{ technicianId: 'tech-sam', name: expect.any(String), count: 2, average: 2.5 }]);
    expect(s.recent).toHaveLength(2);
    expect(s.recent.map((r: { ticketId: string }) => r.ticketId)).toEqual(expect.arrayContaining(['RES-101', created.id]));
    expect(s.recent.find((r: { ticketId: string }) => r.ticketId === 'RES-101')).toMatchObject({
      title: expect.any(String), residentName: 'Mina', residentUnit: '204', stars: 4, feedback: 'Good job.', technicianName: expect.any(String),
    });
  });

  it('is applied to an existing database that predates ratings', async () => {
    const { migrate } = await import('../src/db/migrate.ts');
    db.exec('DROP TABLE job_ratings');
    db.prepare("DELETE FROM migrations WHERE name = '006_job_ratings.sql'").run();
    expect(migrate(db)).toEqual(['006_job_ratings.sql']);
    await resolve();
    expect((await rate('mina', 'RES-101', { stars: 4 })).status).toBe(200);
  });

  it('is cleared by a demo reset', async () => {
    await resolve();
    await rate('mina', 'RES-101', { stars: 5 });
    resetDatabase(db);
    expect((await summary()).count).toBe(0);
  });
});
