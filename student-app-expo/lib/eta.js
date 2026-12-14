/**
 * Calculate Haversine straight-line distance in kilometers (offline fallback).
 */
export function getDistanceKm(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Fallback straight-line ETA calculation.
 */
export function calculateEtaMinutes(busLocation, stop) {
  if (!busLocation || stop?.latitude == null || stop?.longitude == null) {
    return null;
  }

  const distanceKm = getDistanceKm(
    Number(busLocation.latitude),
    Number(busLocation.longitude),
    Number(stop.latitude),
    Number(stop.longitude)
  );

  if (distanceKm < 0.08) {
    return { minutes: 0, distanceKm, label: 'Arriving now', isRoad: false };
  }

  const effectiveSpeedKmh =
    Number(busLocation.speed) >= 5 ? Number(busLocation.speed) : 30;
  const minutes = Math.max(1, Math.round((distanceKm / effectiveSpeedKmh) * 60));

  return {
    minutes,
    distanceKm,
    label: minutes <= 1 ? '~1 min' : `~${minutes} min`,
    isRoad: false,
  };
}

/**
 * Fetch real road driving distance and ETA from OSRM (OpenStreetMap routing).
 * Falls back to Haversine if OSRM is unavailable.
 */
export async function fetchRoadEta(busLocation, stop) {
  if (!busLocation || stop?.latitude == null || stop?.longitude == null) {
    return null;
  }

  const fromLat = Number(busLocation.latitude);
  const fromLng = Number(busLocation.longitude);
  const toLat = Number(stop.latitude);
  const toLng = Number(stop.longitude);

  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=false`;
    const res = await fetch(url);
    const json = await res.json();

    if (json?.code === 'Ok' && json.routes?.[0]) {
      const roadMeters = json.routes[0].distance;
      const roadSeconds = json.routes[0].duration;
      const distanceKm = roadMeters / 1000;

      if (distanceKm < 0.08) {
        return { minutes: 0, distanceKm, label: 'Arriving now', isRoad: true };
      }

      const minutes = Math.max(1, Math.round(roadSeconds / 60));
      return {
        minutes,
        distanceKm,
        label: minutes <= 1 ? '~1 min' : `~${minutes} min`,
        isRoad: true,
      };
    }
  } catch {
    // Fall back to Haversine below
  }

  return calculateEtaMinutes(busLocation, stop);
}

export function formatSecondsAgo(isoTimestamp) {
  if (!isoTimestamp) return 'Unknown';
  const diffSec = Math.max(
    0,
    Math.floor((Date.now() - new Date(isoTimestamp).getTime()) / 1000)
  );
  if (diffSec < 10) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  return `${mins}m ago`;
}
