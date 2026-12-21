const EARTH_RADIUS_METERS = 6371000;

export const DEFAULT_EMA_ALPHA = 0.4;
export const MAX_GPS_ACCURACY_METERS = 50;
export const MIN_TIME_DELTA_SEC = 0.5;
export const MAX_REALISTIC_SPEED_KMH = 120;
export const STATIONARY_SPEED_KMH = 2.0;
export const STATIONARY_DISTANCE_METERS = 3.0;

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

/**
 * Haversine distance in metres between two GPS coordinates.
 */
export function haversineMeters(lat1, lng1, lat2, lng2) {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * EARTH_RADIUS_METERS * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Creates a stateful speed processor that:
 * 1. Uses native GNSS Doppler speed (coords.speed * 3.6) when valid.
 * 2. Falls back to Haversine distance / time delta when native speed is unavailable/unreliable.
 * 3. Validates GPS accuracy, timestamps, stationary state, and unrealistic spikes.
 * 4. Smooths output using an Exponential Moving Average (EMA).
 */
export function createSpeedTracker({
  alpha = DEFAULT_EMA_ALPHA,
  maxAccuracyMeters = MAX_GPS_ACCURACY_METERS,
  minTimeDeltaSec = MIN_TIME_DELTA_SEC,
  maxRealisticSpeedKmh = MAX_REALISTIC_SPEED_KMH,
  stationarySpeedKmh = STATIONARY_SPEED_KMH,
  stationaryDistanceMeters = STATIONARY_DISTANCE_METERS,
} = {}) {
  let prevSample = null;
  let prevFilteredSpeed = 0;

  const reset = () => {
    prevSample = null;
    prevFilteredSpeed = 0;
  };

  const update = (position) => {
    const coords = position?.coords || {};
    const lat = Number(coords.latitude);
    const lng = Number(coords.longitude);
    const accuracy =
      typeof coords.accuracy === 'number' && Number.isFinite(coords.accuracy)
        ? coords.accuracy
        : null;
    const timestamp =
      typeof position?.timestamp === 'number' && Number.isFinite(position.timestamp)
        ? position.timestamp
        : Date.now();

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return { speedKmh: prevFilteredSpeed, source: 'invalid_coords', accepted: false };
    }

    // Reject low-accuracy fixes to avoid false movement spikes
    if (accuracy !== null && accuracy > maxAccuracyMeters) {
      return { speedKmh: prevFilteredSpeed, source: 'poor_accuracy', accepted: false };
    }

    // Validate timestamp ordering and minimum interval
    let dtSec = null;
    if (prevSample) {
      dtSec = (timestamp - prevSample.timestamp) / 1000;
      if (dtSec < minTimeDeltaSec) {
        return { speedKmh: prevFilteredSpeed, source: 'stale_timestamp', accepted: false };
      }
    }

    let rawSpeedKmh = null;
    let source = 'stationary';

    // Primary: Native GNSS Doppler speed (m/s -> km/h)
    const nativeSpeedMs = coords.speed;
    if (
      typeof nativeSpeedMs === 'number' &&
      Number.isFinite(nativeSpeedMs) &&
      nativeSpeedMs >= 0
    ) {
      const nativeKmh = nativeSpeedMs * 3.6;
      if (nativeKmh <= maxRealisticSpeedKmh) {
        rawSpeedKmh = nativeKmh;
        source = 'native_gps';
      }
    }

    // Fallback: Haversine distance / time delta
    if (rawSpeedKmh === null) {
      if (prevSample && dtSec !== null && dtSec <= 60) {
        const distanceMeters = haversineMeters(
          prevSample.latitude,
          prevSample.longitude,
          lat,
          lng
        );

        if (distanceMeters < stationaryDistanceMeters) {
          rawSpeedKmh = 0;
          source = 'stationary';
        } else {
          const calcKmh = (distanceMeters / dtSec) * 3.6;
          if (calcKmh <= maxRealisticSpeedKmh) {
            rawSpeedKmh = calcKmh;
            source = 'haversine_fallback';
          } else {
            // Reject unrealistic speed spike
            prevSample = { latitude: lat, longitude: lng, timestamp };
            return { speedKmh: prevFilteredSpeed, source: 'spike_rejected', accepted: false };
          }
        }
      } else {
        rawSpeedKmh = 0;
        source = 'initial';
      }
    }

    // Stationary detection
    if (rawSpeedKmh < stationarySpeedKmh) {
      rawSpeedKmh = 0;
    }

    // Exponential Moving Average (EMA)
    const ema = alpha * rawSpeedKmh + (1 - alpha) * prevFilteredSpeed;
    const filteredSpeed =
      rawSpeedKmh === 0 && ema < 1.0 ? 0 : Number(ema.toFixed(1));

    prevFilteredSpeed = filteredSpeed;
    prevSample = { latitude: lat, longitude: lng, timestamp };

    return {
      speedKmh: filteredSpeed,
      rawSpeedKmh: Number(rawSpeedKmh.toFixed(1)),
      source,
      accepted: true,
    };
  };

  return { update, reset };
}
