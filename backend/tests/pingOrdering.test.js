import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePingOrdering } from '../src/utils/pingOrdering.js';

const SERVER_NOW = new Date('2026-12-21T10:00:00.000Z');

test('accepts ping when phone clock is behind server (within 5 min) and sets liveUpdatedAt to server time', () => {
  const clientBehind = '2026-12-21T09:58:00.000Z'; // 2 min behind
  const res = evaluatePingOrdering({
    recordedAt: clientBehind,
    latestTripRecordedAt: '2026-12-21T09:57:50.000Z',
    serverNow: SERVER_NOW,
  });

  assert.equal(res.accepted, true);
  assert.equal(res.stale, false);
  assert.equal(res.liveUpdatedAt, SERVER_NOW.toISOString());
  assert.equal(res.historyRecordedAt, clientBehind);
});

test('accepts ping when phone clock is ahead of server (within 5 min) and uses server time for liveUpdatedAt', () => {
  const clientAhead = '2026-12-21T10:02:00.000Z'; // 2 min ahead
  const res = evaluatePingOrdering({
    recordedAt: clientAhead,
    latestTripRecordedAt: '2026-12-21T10:01:55.000Z',
    serverNow: SERVER_NOW,
  });

  assert.equal(res.accepted, true);
  assert.equal(res.stale, false);
  assert.equal(res.liveUpdatedAt, SERVER_NOW.toISOString());
  assert.equal(res.historyRecordedAt, clientAhead);
});

test('treats missing or invalid recorded_at as missing, accepts ping, and uses server time', () => {
  for (const badValue of [undefined, null, '', 'not-a-date']) {
    const res = evaluatePingOrdering({
      recordedAt: badValue,
      latestTripRecordedAt: '2026-12-21T10:01:00.000Z',
      serverNow: SERVER_NOW,
    });

    assert.equal(res.accepted, true);
    assert.equal(res.stale, false);
    assert.equal(res.liveUpdatedAt, SERVER_NOW.toISOString());
    assert.equal(res.historyRecordedAt, SERVER_NOW.toISOString());
  }
});

test('treats recorded_at more than 5 minutes off from server time as missing and accepts ping', () => {
  const tooFarBehind = '2026-12-21T09:54:00.000Z'; // 6 min behind
  const tooFarAhead = '2026-12-21T10:06:00.000Z'; // 6 min ahead

  for (const skewed of [tooFarBehind, tooFarAhead]) {
    const res = evaluatePingOrdering({
      recordedAt: skewed,
      latestTripRecordedAt: '2026-12-21T10:01:00.000Z',
      serverNow: SERVER_NOW,
    });

    assert.equal(res.accepted, true);
    assert.equal(res.stale, false);
    assert.equal(res.liveUpdatedAt, SERVER_NOW.toISOString());
    assert.equal(res.historyRecordedAt, SERVER_NOW.toISOString());
  }
});

test('drops genuinely older ping from the same trip', () => {
  const res = evaluatePingOrdering({
    recordedAt: '2026-12-21T09:59:40.000Z',
    latestTripRecordedAt: '2026-12-21T09:59:50.000Z',
    serverNow: SERVER_NOW,
  });

  assert.equal(res.accepted, false);
  assert.equal(res.stale, true);
  assert.equal(res.reason, 'older_than_latest_trip_ping');
});

test('accepts ping when there is no prior ping for this trip (e.g. after a different trip)', () => {
  const res = evaluatePingOrdering({
    recordedAt: '2026-12-21T09:59:30.000Z',
    latestTripRecordedAt: null,
    serverNow: SERVER_NOW,
  });

  assert.equal(res.accepted, true);
  assert.equal(res.stale, false);
  assert.equal(res.liveUpdatedAt, SERVER_NOW.toISOString());
  assert.equal(res.historyRecordedAt, '2026-12-21T09:59:30.000Z');
});
