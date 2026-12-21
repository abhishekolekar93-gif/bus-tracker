import { Router } from 'express';
import { authenticateUser, requireRole } from '../middlewares/auth.js';
import { supabaseAdmin } from '../config/supabase.js';
import {
  OPERATING_AREA_CENTER,
  OPERATING_AREA_RADIUS_KM,
  DEFAULT_STOP_GEOFENCE_METERS,
  distanceFromChikodiKm,
} from '../utils/geofence.js';
import { isMissingColumnError } from '../utils/pingOrdering.js';

const router = Router();

const GENERIC_PLACE_WORDS = new Set([
  'bus', 'stop', 'stand', 'terminal', 'termial', 'terminl', 'stnd', 'busstand',
  'station', 'campus', 'road', 'cross', 'circle', 'gate', 'near', 'main',
  'old', 'new', 'karnataka', 'belagavi', 'india',
]);

function extractPlaceKeywords(query) {
  return query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !GENERIC_PLACE_WORDS.has(w));
}

function normalizeStopRadius(val) {
  if (val === undefined || val === null || val === '') return DEFAULT_STOP_GEOFENCE_METERS;
  const num = parseInt(val, 10);
  if (!Number.isFinite(num)) return DEFAULT_STOP_GEOFENCE_METERS;
  return Math.max(20, Math.min(5000, num));
}

/**
 * GET /api/routes/places/search?q=...
 * Prioritizes Google Places API biased to the 60 km operating area around Chikodi, Karnataka.
 * Falls back to strict OpenStreetMap/Photon matching without substituting a different town/village.
 */
router.get('/places/search', authenticateUser, requireRole(['admin']), async (req, res) => {
  try {
    const raw = String(req.query.q || '').trim();
    if (!raw) {
      return res.status(400).json({ success: false, message: 'Search query (q) is required.' });
    }

    const googleApiKey = process.env.GOOGLE_MAPS_API_KEY || process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
    const results = [];
    let source = 'openstreetmap';

    // 1. Prioritize Google Places API Text Search (biased to 60 km around Chikodi)
    if (googleApiKey) {
      try {
        const radiusMeters = OPERATING_AREA_RADIUS_KM * 1000;
        const url = `https://maps.googleapis.com/maps/api/place/textsearch/json?query=${encodeURIComponent(raw)}&location=${OPERATING_AREA_CENTER.lat},${OPERATING_AREA_CENTER.lng}&radius=${radiusMeters}&region=in&key=${encodeURIComponent(googleApiKey)}`;
        const gRes = await fetch(url);
        const gData = await gRes.json();

        if (gData?.status === 'OK' && Array.isArray(gData.results)) {
          source = 'google_places';
          for (const place of gData.results.slice(0, 6)) {
            const lat = Number(place.geometry?.location?.lat);
            const lng = Number(place.geometry?.location?.lng);
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
            const distanceKm = Number(distanceFromChikodiKm(lat, lng).toFixed(2));
            results.push({
              place_id: `gmaps-${place.place_id}`,
              name: place.name,
              display_name: place.name && place.formatted_address
                ? `${place.name}, ${place.formatted_address}`
                : place.formatted_address || place.name,
              lat,
              lng,
              distance_from_chikodi_km: distanceKm,
              within_operating_area: distanceKm <= OPERATING_AREA_RADIUS_KM,
              source: 'google_places',
            });
          }
        }
      } catch (err) {
        console.error('Google Places search error:', err.message);
      }
    }

    // 2. Fallback to OpenStreetMap Nominatim + Photon with strict town matching (never substitute another town)
    if (results.length === 0) {
      const keywords = extractPlaceKeywords(raw);
      const lower = raw.toLowerCase();
      const queriesToTry = [raw];

      if (lower.includes('bus terminal') || lower.includes('bus termial') || lower.includes('bus stop')) {
        queriesToTry.push(raw.replace(/bus\s*(terminal|termial|stop)/gi, 'bus stand'));
      }
      if (lower.includes('klecet')) {
        queriesToTry.push('KLE College of Engineering and Technology, Chikodi');
      }
      if (keywords.length > 0 && !lower.includes('karnataka')) {
        queriesToTry.push(`${raw}, Karnataka`);
        queriesToTry.push(`${keywords.join(' ')}, Belagavi, Karnataka`);
      }

      const candidates = [];

      for (const q of queriesToTry.slice(0, 4)) {
        try {
          const nUrl = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=6&countrycodes=in&q=${encodeURIComponent(q)}`;
          const nRes = await fetch(nUrl, { headers: { 'User-Agent': 'CampusBusTracker/1.0' } });
          const nData = await nRes.json();
          if (Array.isArray(nData)) {
            for (const item of nData) {
              const lat = parseFloat(item.lat);
              const lng = parseFloat(item.lon);
              if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
              const addr = item.address || {};
              const primaryLabel = (item.display_name || '').split(',')[0].toLowerCase();
              const townLabel = (addr.city || addr.town || addr.village || addr.suburb || addr.hamlet || '').toLowerCase();
              candidates.push({
                place_id: `osm-${item.place_id}`,
                name: (item.display_name || '').split(',')[0].trim(),
                display_name: item.display_name,
                lat,
                lng,
                primaryLabel,
                townLabel,
                source: 'openstreetmap',
              });
            }
          }
        } catch {
          // Continue
        }
      }

      try {
        const pUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(raw)}&lat=${OPERATING_AREA_CENTER.lat}&lon=${OPERATING_AREA_CENTER.lng}&limit=6`;
        const pRes = await fetch(pUrl);
        const pData = await pRes.json();
        if (Array.isArray(pData?.features)) {
          for (const f of pData.features) {
            const p = f.properties || {};
            if (p.countrycode && p.countrycode.toUpperCase() !== 'IN') continue;
            const [lng, lat] = f.geometry?.coordinates || [];
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
            const label = [p.name, p.street, p.city || p.town || p.village, p.county, p.state]
              .filter(Boolean)
              .join(', ');
            if (!label) continue;
            candidates.push({
              place_id: `photon-${p.osm_id || `${lat}-${lng}`}`,
              name: p.name || p.city || p.town || p.village || label.split(',')[0],
              display_name: label,
              lat,
              lng,
              primaryLabel: String(p.name || '').toLowerCase(),
              townLabel: String(p.city || p.town || p.village || '').toLowerCase(),
              source: 'openstreetmap',
            });
          }
        }
      } catch {
        // Continue
      }

      // Strict filter: primary place name or town/city/village must match the primary keyword
      // (prevents "Chikodi Bus Terminal" from returning "Kabbur Bus Stand" or other cities/countries)
      const strictMatches = candidates.filter((c) => {
        if (keywords.length === 0) return true;
        return keywords.every((kw) => c.primaryLabel.includes(kw) || c.townLabel.includes(kw));
      });

      const seen = new Set();
      for (const item of strictMatches) {
        const key = `${item.lat.toFixed(4)},${item.lng.toFixed(4)}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const distanceKm = Number(distanceFromChikodiKm(item.lat, item.lng).toFixed(2));
        results.push({
          place_id: item.place_id,
          name: item.name,
          display_name: item.display_name,
          lat: Number(item.lat.toFixed(6)),
          lng: Number(item.lng.toFixed(6)),
          distance_from_chikodi_km: distanceKm,
          within_operating_area: distanceKm <= OPERATING_AREA_RADIUS_KM,
          source: item.source,
        });
      }

      // Sort: within 60 km first, then closest to Chikodi
      results.sort((a, b) => {
        if (a.within_operating_area !== b.within_operating_area) {
          return a.within_operating_area ? -1 : 1;
        }
        return a.distance_from_chikodi_km - b.distance_from_chikodi_km;
      });
    }

    return res.json({
      success: true,
      source,
      google_places_configured: Boolean(googleApiKey),
      operating_area: {
        center: OPERATING_AREA_CENTER,
        radius_km: OPERATING_AREA_RADIUS_KM,
      },
      data: results.slice(0, 6),
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || 'Location search failed.',
    });
  }
});

/**
 * GET /api/routes
 * List all bus routes along with their ordered stops.
 * Accessible to Students, Drivers, and Admins.
 */
router.get('/', authenticateUser, async (req, res) => {
  try {
    const { data: routes, error } = await supabaseAdmin
      .from('routes')
      .select(`
        id,
        route_name,
        start_point,
        end_point,
        description,
        created_at,
        bus_stops(*)
      `)
      .order('route_name', { ascending: true });

    if (error) throw error;

    // Ensure stops are sorted by stop_order
    const formattedRoutes = routes.map((r) => ({
      ...r,
      bus_stops: (r.bus_stops || []).sort((a, b) => a.stop_order - b.stop_order),
    }));

    return res.json({ success: true, data: formattedRoutes });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to fetch routes.', error: error.message });
  }
});

/**
 * GET /api/routes/:id
 * Get single route details with ordered stops.
 */
router.get('/:id', authenticateUser, async (req, res) => {
  try {
    const { id } = req.params;

    const { data: route, error } = await supabaseAdmin
      .from('routes')
      .select('*, bus_stops(*)')
      .eq('id', id)
      .single();

    if (error || !route) {
      return res.status(404).json({ success: false, message: 'Route not found.' });
    }

    route.bus_stops = (route.bus_stops || []).sort((a, b) => a.stop_order - b.stop_order);

    return res.json({ success: true, data: route });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to fetch route details.', error: error.message });
  }
});

/**
 * POST /api/routes
 * Create a new route. (Admin only)
 */
router.post('/', authenticateUser, requireRole(['admin']), async (req, res) => {
  try {
    const { route_name, start_point, end_point, description } = req.body;

    if (!route_name || !start_point || !end_point) {
      return res.status(400).json({
        success: false,
        message: 'route_name, start_point, and end_point are required.',
      });
    }

    const { data, error } = await supabaseAdmin
      .from('routes')
      .insert([{ route_name, start_point, end_point, description }])
      .select()
      .single();

    if (error) throw error;

    return res.status(201).json({ success: true, message: 'Route created successfully.', data });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to create route.', error: error.message });
  }
});

/**
 * PUT /api/routes/:id
 * Update route details. (Admin only)
 */
router.put('/:id', authenticateUser, requireRole(['admin']), async (req, res) => {
  try {
    const { id } = req.params;
    const { route_name, start_point, end_point, description } = req.body;

    const { data, error } = await supabaseAdmin
      .from('routes')
      .update({ route_name, start_point, end_point, description })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;

    return res.json({ success: true, message: 'Route updated successfully.', data });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to update route.', error: error.message });
  }
});

/**
 * DELETE /api/routes/:id
 * Delete a route. (Admin only)
 */
router.delete('/:id', authenticateUser, requireRole(['admin']), async (req, res) => {
  try {
    const { id } = req.params;

    const { error } = await supabaseAdmin
      .from('routes')
      .delete()
      .eq('id', id);

    if (error) throw error;

    return res.json({ success: true, message: 'Route deleted successfully.' });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to delete route.', error: error.message });
  }
});

/**
 * POST /api/routes/:id/stops
 * Add a bus stop to a route. (Admin only)
 */
router.post('/:id/stops', authenticateUser, requireRole(['admin']), async (req, res) => {
  try {
    const { id: route_id } = req.params;
    const {
      stop_name,
      latitude,
      longitude,
      stop_order,
      estimated_arrival_minutes,
      geofence_radius_meters,
    } = req.body;

    if (!stop_name || latitude === undefined || longitude === undefined || !stop_order) {
      return res.status(400).json({
        success: false,
        message: 'stop_name, latitude, longitude, and stop_order are required.',
      });
    }

    const radiusMeters = normalizeStopRadius(geofence_radius_meters);
    const basePayload = {
      route_id,
      stop_name,
      latitude: parseFloat(latitude),
      longitude: parseFloat(longitude),
      stop_order: parseInt(stop_order, 10),
      estimated_arrival_minutes: parseInt(estimated_arrival_minutes || 0, 10),
    };

    let { data, error } = await supabaseAdmin
      .from('bus_stops')
      .insert([{ ...basePayload, geofence_radius_meters: radiusMeters }])
      .select()
      .single();

    // Graceful fallback if migration 003_stop_geofence_radius.sql hasn't been applied yet
    if (isMissingColumnError(error)) {
      ({ data, error } = await supabaseAdmin
        .from('bus_stops')
        .insert([basePayload])
        .select()
        .single());
    }

    if (error) throw error;

    return res.status(201).json({ success: true, message: 'Bus stop added successfully.', data });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({
        success: false,
        message: 'A stop with this Sequence Order already exists on this route. Please use the next sequence number.',
        error: error.message,
      });
    }
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to add bus stop.',
      error: error.message,
    });
  }
});

/**
 * PUT /api/routes/stops/:stopId
 * Update an existing bus stop's name, coordinates, order, or ETA. (Admin only)
 */
router.put('/stops/:stopId', authenticateUser, requireRole(['admin']), async (req, res) => {
  try {
    const { stopId } = req.params;
    const {
      stop_name,
      latitude,
      longitude,
      stop_order,
      estimated_arrival_minutes,
      geofence_radius_meters,
    } = req.body;

    if (!stop_name || latitude === undefined || longitude === undefined || !stop_order) {
      return res.status(400).json({
        success: false,
        message: 'stop_name, latitude, longitude, and stop_order are required.',
      });
    }

    const radiusMeters = normalizeStopRadius(geofence_radius_meters);
    const basePayload = {
      stop_name,
      latitude: parseFloat(latitude),
      longitude: parseFloat(longitude),
      stop_order: parseInt(stop_order, 10),
      estimated_arrival_minutes: parseInt(estimated_arrival_minutes || 0, 10),
    };

    let { data, error } = await supabaseAdmin
      .from('bus_stops')
      .update({ ...basePayload, geofence_radius_meters: radiusMeters })
      .eq('id', stopId)
      .select()
      .single();

    if (isMissingColumnError(error)) {
      ({ data, error } = await supabaseAdmin
        .from('bus_stops')
        .update(basePayload)
        .eq('id', stopId)
        .select()
        .single());
    }

    if (error) throw error;

    return res.json({ success: true, message: 'Bus stop updated successfully.', data });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({
        success: false,
        message: 'A stop with this Sequence Order already exists on this route. Please choose a different sequence number.',
        error: error.message,
      });
    }
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to update bus stop.',
      error: error.message,
    });
  }
});

/**
 * DELETE /api/routes/stops/:stopId
 * Delete a single bus stop. (Admin only)
 */
router.delete('/stops/:stopId', authenticateUser, requireRole(['admin']), async (req, res) => {
  try {
    const { stopId } = req.params;

    const { error } = await supabaseAdmin
      .from('bus_stops')
      .delete()
      .eq('id', stopId);

    if (error) throw error;

    return res.json({ success: true, message: 'Bus stop deleted successfully.' });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to delete bus stop.', error: error.message });
  }
});

export default router;

