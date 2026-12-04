import { describe, expect, test } from 'vitest';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../src/db/connection.ts';
import { initDatabase } from '../src/db/init.ts';
import { advanceClock, useLiveClock } from '../src/db/clock.ts';
import { listEvents } from '../src/workflow/events.ts';
import { migrate } from '../src/db/migrate.ts';
import { resetDatabase } from '../src/db/reset.ts';
import { SEED_CLOCK } from '../src/db/seed.ts';
import { getTicketForResident, listTicketsForResident } from '../src/db/tickets.ts';
import { getNow } from '../src/db/clock.ts';
import { applyAction } from '../src/workflow/transitions.ts';
import { createApp } from '../src/app.ts';
import { dumpAll, eventTypes, freshDb, mina, tech } from './helpers.ts';

test('live clock uses current UTC time without changing isolated demo clocks', () => {
  const live = freshDb();
  const demo = freshDb();
  try {
    useLiveClock(live);
    const before = Date.now();
    const timestamp = getNow(live);
    expect(Date.parse(timestamp)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(timestamp)).toBeLessThanOrEqual(Date.now());
    expect(timestamp.endsWith('Z')).toBe(true);
    expect(getNow(demo)).toBe(SEED_CLOCK);
  } finally {
    live.close();
    demo.close();
  }
});

describe('migrations', () => {
  test('are tracked and only applied once', () => {
    const db = openDatabase(':memory:');
    expect(migrate(db)).toEqual(['001_init.sql', '002_follow_ups.sql', '003_self_help.sql', '004_reporting_chats.sql', '005_resident_chat_history.sql', '006_job_ratings.sql', '007_visit_preferences.sql']);
    expect(migrate(db)).toEqual([]);
  });

  test('status CHECK rejects unknown statuses', () => {
    const db = freshDb();
    expect(() => db.prepare("UPDATE tickets SET status = 'in progress' WHERE id = 'RES-101'").run()).toThrow(/CHECK/);
    expect(() => db.prepare("UPDATE tickets SET status = 'cancelled' WHERE id = 'RES-101'").run()).not.toThrow();
  });

  test('follow_ups cannot double-fire for the same due key', () => {
    const db = freshDb();
    const insert = db.prepare("INSERT INTO follow_ups (ticket_id, due_key, due_at, action) VALUES ('RES-101', 'confirm-48h', ?, 'reminder')");
    insert.run(SEED_CLOCK);
    expect(() => insert.run(SEED_CLOCK)).toThrow(/UNIQUE/);
  });
});

describe('restart', () => {
  test('data survives a server restart: no re-migration, no re-seed', () => {
    const dir = mkdtempSync(join(tmpdir(), 'resolve-restart-'));
    const path = join(dir, 'resolve.db');
    try {
      const first = initDatabase(path);
      applyAction(first, 'RES-101', { type: 'resident_confirm', resolved: false }, mina);
      advanceClock(first, 5);
      const events = listEvents(first, 'RES-101');
      first.close();

      const second = initDatabase(path);
      expect(migrate(second)).toEqual([]);
      expect(getTicketForResident(second, 'RES-101', 'mina')?.status).toBe('awaiting update');
      expect(listEvents(second, 'RES-101')).toEqual(events);
      expect(getNow(second)).toBe('2026-01-12T14:00:00.000Z');
      expect(second.prepare('SELECT COUNT(*) AS n FROM residents').get()).toEqual({ n: 2 });
      second.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('seed', () => {
  test('matches the web mock', () => {
    const db = freshDb();
    expect(getNow(db)).toBe(SEED_CLOCK);
    expect(listTicketsForResident(db, 'mina').map(t => [t.id, t.title, t.status])).toEqual([
      ['RES-103', 'Sticking cabinet door', 'submitted'],
      ['RES-102', 'Dishwasher not draining', 'assigned'],
      ['RES-101', 'Kitchen faucet dripping', 'awaiting resident confirmation'],
    ]);
    expect(eventTypes(db, 'RES-101')).toEqual(['created', 'repair_attempted']);
    expect(eventTypes(db, 'RES-102')).toEqual(['created']);
    expect(listTicketsForResident(db, 'alex')).toEqual([]);
  });

  test('is deterministic, and reset restores identical data', () => {
    const a = freshDb();
    const b = freshDb();
    const seeded = dumpAll(a);
    expect(dumpAll(b)).toEqual(seeded);

    applyAction(a, 'RES-101', { type: 'resident_confirm', resolved: false }, mina);
    applyAction(a, 'RES-101', { type: 'repair_attempted' }, tech);
    expect(dumpAll(a)).not.toEqual(seeded);

    resetDatabase(a);
    expect(dumpAll(a)).toEqual(seeded);
  });
});

describe('resident-scoped queries', () => {
  test('never return another resident\'s tickets', () => {
    const db = freshDb();
    expect(getTicketForResident(db, 'RES-101', 'mina')?.id).toBe('RES-101');
    expect(getTicketForResident(db, 'RES-101', 'alex')).toBeNull();
  });
});

test('GET /api/health', async () => {
  const server = createApp(freshDb()).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try {
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/api/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, clock: SEED_CLOCK });
  } finally {
    server.close();
  }
});
