export const MAX_CLIENT_CLOCK_SKEW_MS = 5 * 60 * 1000;

/**
 * Checks whether a Postgres/PostgREST error indicates a missing column.
 * PostgREST returns 'PGRST204' on inserts/updates and PostgreSQL returns '42703' on selects.
 */
export function isMissingColumnError(err) {
  return err?.code === '42703' || err?.code === 'PGRST204';
}

/**
 * Pure ordering decision for incoming GPS pings on a trip.
 *
 * - `bus_locations.updated_at` (`liveUpdatedAt`) always uses `serverNow`.
 * - Client `recordedAt` is only used to order pings within the same `trip_id` and
 *   to populate `location_history.recorded_at`.
 * - If `recordedAt` is missing, invalid, or > 5 minutes from `serverNow`, it is
 *   treated as missing: the ping is accepted and `serverNow` is used.
 * - If `recordedAt` is valid and strictly older than `latestTripRecordedAt` for the
 *   same trip, the ping is dropped (`accepted: false, stale: true`).
 */
export function evaluatePingOrdering({
  recordedAt,
  latestTripRecordedAt = null,
  serverNow = new Date(),
  maxClockSkewMs = MAX_CLIENT_CLOCK_SKEW_MS,
} = {}) {
  const serverDate = serverNow instanceof Date ? serverNow : new Date(serverNow);
  const serverNowMs = Number.isFinite(serverDate.getTime()) ? serverDate.getTime() : Date.now();
  const serverNowIso = new Date(serverNowMs).toISOString();

  let clientMs = null;
  let clientTimeValid = false;

  if (recordedAt !== undefined && recordedAt !== null && recordedAt !== '') {
    const parsedMs = new Date(recordedAt).getTime();
    if (Number.isFinite(parsedMs) && Math.abs(parsedMs - serverNowMs) <= maxClockSkewMs) {
      clientMs = parsedMs;
      clientTimeValid = true;
    }
  }

  const latestMs =
    latestTripRecordedAt !== undefined &&
    latestTripRecordedAt !== null &&
    latestTripRecordedAt !== ''
      ? new Date(latestTripRecordedAt).getTime()
      : NaN;

  if (clientTimeValid && Number.isFinite(latestMs) && clientMs < latestMs) {
    return {
      accepted: false,
      stale: true,
      historyRecordedAt: new Date(clientMs).toISOString(),
      liveUpdatedAt: serverNowIso,
      reason: 'older_than_latest_trip_ping',
    };
  }

  return {
    accepted: true,
    stale: false,
    historyRecordedAt: clientTimeValid ? new Date(clientMs).toISOString() : serverNowIso,
    liveUpdatedAt: serverNowIso,
    reason: clientTimeValid ? 'client_time_accepted' : 'server_time_fallback',
  };
}
