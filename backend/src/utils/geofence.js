const EARTH_RADIUS_KM = 6371;

export const OPERATING_AREA_CENTER = {
  name: 'Chikodi, Karnataka',
  lat: 16.4307,
  lng: 74.5817,
};
export const OPERATING_AREA_RADIUS_KM = parseFloat(process.env.OPERATING_AREA_RADIUS_KM || '60');
export const DEFAULT_STOP_GEOFENCE_METERS = 150;

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

/**
 * Haversine distance in kilometers between two coordinates.
 */
export function haversineKm(lat1, lng1, lat2, lng2) {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Haversine distance in meters between two coordinates.
 */
export function haversineMeters(lat1, lng1, lat2, lng2) {
  return haversineKm(lat1, lng1, lat2, lng2) * 1000;
}

/**
 * Distance in km from Chikodi, Karnataka reference point.
 */
export function distanceFromChikodiKm(lat, lng) {
  return haversineKm(OPERATING_AREA_CENTER.lat, OPERATING_AREA_CENTER.lng, lat, lng);
}

/**
 * Evaluates bus arrival/departure status against each stop's individual geofence radius (default 150 m).
 */
export function evaluateStopGeofences(lat, lng, orderedStops = []) {
  if (!orderedStops || orderedStops.length === 0) {
    return {
      arrived_stop: null,
      nearest_stop: null,
      stops_status: [],
    };
  }

  let nearestStop = null;
  let arrivedStop = null;
  const stopsStatus = [];

  for (const stop of orderedStops) {
    const sLat = Number(stop.latitude);
    const sLng = Number(stop.longitude);
    const radiusMeters = Number(stop.geofence_radius_meters || DEFAULT_STOP_GEOFENCE_METERS);
    const distanceMeters = Math.round(haversineMeters(lat, lng, sLat, sLng));
    const inside = distanceMeters <= radiusMeters;

    const entry = {
      stop_id: stop.id,
      stop_name: stop.stop_name,
      stop_order: stop.stop_order,
      distance_meters: distanceMeters,
      geofence_radius_meters: radiusMeters,
      inside_stop_geofence: inside,
      status: inside ? 'arrived' : 'away',
    };

    stopsStatus.push(entry);

    if (!nearestStop || distanceMeters < nearestStop.distance_meters) {
      nearestStop = entry;
    }
    if (inside && (!arrivedStop || distanceMeters < arrivedStop.distance_meters)) {
      arrivedStop = entry;
    }
  }

  return {
    arrived_stop: arrivedStop,
    nearest_stop: nearestStop,
    stops_status: stopsStatus,
  };
}

/**
 * Shortest distance (km) from point P(lat, lng) to line segment AB using
 * equirectangular projection (accurate for local/regional bus corridors).
 */
function pointToSegmentKm(lat, lng, aLat, aLng, bLat, bLng) {
  const refLatRad = toRad((aLat + bLat) / 2);
  const kmPerDegLat = 111.32;
  const kmPerDegLng = 111.32 * Math.cos(refLatRad);

  const px = (lng - aLng) * kmPerDegLng;
  const py = (lat - aLat) * kmPerDegLat;
  const bx = (bLng - aLng) * kmPerDegLng;
  const by = (bLat - aLat) * kmPerDegLat;

  const lenSq = bx * bx + by * by;
  if (lenSq === 0) {
    return Math.hypot(px, py);
  }

  const t = Math.max(0, Math.min(1, (px * bx + py * by) / lenSq));
  const projX = t * bx;
  const projY = t * by;
  return Math.hypot(px - projX, py - projY);
}

/**
 * Computes minimum distance (km) from a GPS point to a route's ordered stops corridor.
 */
export function distanceFromRouteKm(lat, lng, orderedStops = []) {
  if (!orderedStops || orderedStops.length === 0) {
    return 0;
  }

  if (orderedStops.length === 1) {
    const s = orderedStops[0];
    return haversineKm(lat, lng, Number(s.latitude), Number(s.longitude));
  }

  let minKm = Infinity;
  for (let i = 0; i < orderedStops.length - 1; i++) {
    const a = orderedStops[i];
    const b = orderedStops[i + 1];
    const d = pointToSegmentKm(
      lat,
      lng,
      Number(a.latitude),
      Number(a.longitude),
      Number(b.latitude),
      Number(b.longitude)
    );
    if (d < minKm) minKm = d;
  }

  return minKm;
}
