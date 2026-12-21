import { Router } from 'express';
import { authenticateUser, requireRole } from '../middlewares/auth.js';
import { supabaseAdmin } from '../config/supabase.js';
import { distanceFromRouteKm, evaluateStopGeofences } from '../utils/geofence.js';
import { evaluatePingOrdering, isMissingColumnError } from '../utils/pingOrdering.js';

const router = Router();
const GEOFENCE_RADIUS_KM = parseFloat(process.env.GEOFENCE_RADIUS_KM || '60.0');

/**
 * POST /api/location/update
 * Driver live GPS ping ingestion with dynamic route geofencing.
 * 
 * 1. Verifies trip is in_progress.
 * 2. Resolves the latest admin-assigned route for this bus (so admin route changes apply live).
 * 3. Checks whether the GPS coordinate is within GEOFENCE_RADIUS_KM of the route corridor.
 * 4. Only shares/saves location when inside the geofence.
 */
router.post('/update', authenticateUser, requireRole(['driver']), async (req, res) => {
  try {
    const {
      trip_id,
      bus_id,
      latitude,
      longitude,
      speed = 0.0,
      heading = 0.0,
      recorded_at,
    } = req.body;

    if (!trip_id || !bus_id || latitude === undefined || longitude === undefined) {
      return res.status(400).json({
        success: false,
        message: 'Missing required parameters: trip_id, bus_id, latitude, and longitude.',
      });
    }

    const lat = Number(latitude);
    const lng = Number(longitude);
    const spd = Number.isFinite(Number(speed)) && Number(speed) >= 0 ? Number(speed) : 0;
    const hdg = Number.isFinite(Number(heading)) && Number(heading) >= 0 ? Number(heading) % 360 : 0;

    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return res.status(400).json({
        success: false,
        message: 'Invalid GPS coordinates: latitude (-90..90) and longitude (-180..180) must be finite numbers.',
      });
    }

    // 1. Verify driver identity & active trip ownership in parallel
    const [{ data: driver }, tripQuery] = await Promise.all([
      supabaseAdmin
        .from('drivers')
        .select('id')
        .eq('profile_id', req.user.id)
        .maybeSingle(),
      supabaseAdmin
        .from('trips')
        .select('id, bus_id, driver_id, status, route_id, start_time, current_stop_order, last_stop_id')
        .eq('id', trip_id)
        .eq('status', 'in_progress')
        .single(),
    ]);

    let trip = tripQuery.data;
    let tripError = tripQuery.error;
    if (isMissingColumnError(tripError)) {
      ({ data: trip, error: tripError } = await supabaseAdmin
        .from('trips')
        .select('id, bus_id, driver_id, status, route_id, start_time')
        .eq('id', trip_id)
        .eq('status', 'in_progress')
        .single());
    }

    if (tripError || !trip) {
      return res.status(400).json({
        success: false,
        message: 'Cannot update location: Trip is not active or does not exist.',
      });
    }

    if (!driver || trip.driver_id !== driver.id) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: You can only stream location for your own active trip.',
      });
    }

    if (trip.bus_id !== bus_id) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: bus_id does not match the active trip.',
      });
    }

    // 2. Fetch latest assignment and latest location_history.recorded_at for THIS trip in parallel
    const [{ data: activeAssignment }, { data: latestTripHistory }] = await Promise.all([
      supabaseAdmin
        .from('bus_assignments')
        .select('route_id, assigned_at')
        .eq('bus_id', bus_id)
        .eq('is_active', true)
        .order('assigned_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabaseAdmin
        .from('location_history')
        .select('recorded_at')
        .eq('trip_id', trip_id)
        .order('recorded_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    const ordering = evaluatePingOrdering({
      recordedAt: recorded_at,
      latestTripRecordedAt: latestTripHistory?.recorded_at || null,
      serverNow: new Date(),
    });

    // Drop genuinely out-of-order pings for the same trip
    if (!ordering.accepted) {
      console.warn('[location/update] Dropped stale ping', {
        trip_id,
        bus_id,
        recorded_at,
        latest_trip_recorded_at: latestTripHistory?.recorded_at || null,
      });

      return res.json({
        success: true,
        shared: false,
        stale_ping_ignored: true,
        current_stop_order: trip.current_stop_order ?? 0,
        last_stop_id: trip.last_stop_id ?? null,
        message: 'Ignored out-of-order older GPS ping.',
      });
    }

    const adminReassignedAfterTripStart =
      activeAssignment?.assigned_at &&
      trip.start_time &&
      new Date(activeAssignment.assigned_at) > new Date(trip.start_time);

    const effectiveRouteId = adminReassignedAfterTripStart
      ? activeAssignment.route_id
      : trip.route_id;

    // 3. Fetch ordered stops for the effective route to evaluate geofence
    const { data: stops } = await supabaseAdmin
      .from('bus_stops')
      .select('id, stop_name, latitude, longitude, stop_order, geofence_radius_meters')
      .eq('route_id', effectiveRouteId)
      .order('stop_order', { ascending: true });

    const orderedStops = stops || [];
    const distanceKm = distanceFromRouteKm(lat, lng, orderedStops);
    const stopGeofence = evaluateStopGeofences(lat, lng, orderedStops);
    const hasStops = orderedStops.length > 0;
    const isInsideGeofence = !hasStops || distanceKm <= GEOFENCE_RADIUS_KM;

    if (!isInsideGeofence) {
      // Automatically turn off live sharing when driver leaves the 60 km geofence
      await supabaseAdmin
        .from('bus_locations')
        .delete()
        .eq('bus_id', bus_id);

      return res.json({
        success: true,
        shared: false,
        geofence_active: true,
        inside_geofence: false,
        distance_km: Number(distanceKm.toFixed(2)),
        max_radius_km: GEOFENCE_RADIUS_KM,
        route_id: effectiveRouteId,
        current_stop_order: trip.current_stop_order ?? 0,
        last_stop_id: trip.last_stop_id ?? null,
        message: `Outside ${GEOFENCE_RADIUS_KM} km geofence (${distanceKm.toFixed(2)} km). Location sharing automatically turned off.`,
      });
    }

    // 3b. Monotonic forward-only stop progression when entering a stop's 150m geofence
    let currentStopOrder = Number(trip.current_stop_order || 0);
    let lastStopId = trip.last_stop_id || null;

    if (
      stopGeofence.arrived_stop &&
      Number(stopGeofence.arrived_stop.stop_order) > currentStopOrder
    ) {
      currentStopOrder = Number(stopGeofence.arrived_stop.stop_order);
      lastStopId = stopGeofence.arrived_stop.stop_id;
      const { error: progressErr } = await supabaseAdmin
        .from('trips')
        .update({
          current_stop_order: currentStopOrder,
          last_stop_id: lastStopId,
        })
        .eq('id', trip.id);
      if (progressErr && !isMissingColumnError(progressErr)) {
        console.error('Failed to update trip stop progress:', progressErr.message);
      }
    }

    const nextStop =
      orderedStops.find((s) => Number(s.stop_order) > currentStopOrder) || null;

    // 4. Upsert into bus_locations (server time) and append to location_history in parallel
    const [{ error: liveError }, { error: historyError }] = await Promise.all([
      supabaseAdmin
        .from('bus_locations')
        .upsert(
          {
            bus_id,
            trip_id,
            latitude: lat,
            longitude: lng,
            speed: spd,
            heading: hdg,
            updated_at: ordering.liveUpdatedAt,
          },
          { onConflict: 'bus_id' }
        ),
      supabaseAdmin
        .from('location_history')
        .insert([{
          trip_id,
          bus_id,
          latitude: lat,
          longitude: lng,
          speed: spd,
          heading: hdg,
          recorded_at: ordering.historyRecordedAt,
        }]),
    ]);

    if (liveError) throw liveError;
    if (historyError) {
      console.error('Location history insert error:', historyError.message);
    }

    return res.json({
      success: true,
      shared: true,
      geofence_active: true,
      inside_geofence: true,
      distance_km: Number(distanceKm.toFixed(2)),
      max_radius_km: GEOFENCE_RADIUS_KM,
      route_id: effectiveRouteId,
      current_stop_order: currentStopOrder,
      last_stop_id: lastStopId,
      next_stop: nextStop
        ? {
            id: nextStop.id,
            stop_name: nextStop.stop_name,
            stop_order: nextStop.stop_order,
          }
        : null,
      stop_geofence: stopGeofence,
      message: 'Location updated successfully.',
      data: {
        bus_id,
        latitude: lat,
        longitude: lng,
        updated_at: ordering.liveUpdatedAt,
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Failed to record location update.',
      error: error.message,
    });
  }
});

/**
 * GET /api/location/:busId
 * Fetch latest live location for a specific bus.
 * Accessible to Students, Drivers, Admins.
 */
router.get('/:busId', authenticateUser, async (req, res) => {
  try {
    const { busId } = req.params;

    const { data: location, error } = await supabaseAdmin
      .from('bus_locations')
      .select(`
        bus_id,
        trip_id,
        latitude,
        longitude,
        speed,
        heading,
        updated_at,
        bus:buses(bus_number, plate_number, status)
      `)
      .eq('bus_id', busId)
      .maybeSingle();

    if (error) throw error;

    if (!location) {
      return res.status(404).json({
        success: false,
        message: 'No live location available for this bus.',
      });
    }

    return res.json({ success: true, data: location });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to fetch location.', error: error.message });
  }
});

/**
 * GET /api/location/all/live
 * Fetch current locations for all active buses (for Admin fleet map or Student list).
 */
router.get('/all/live', authenticateUser, async (req, res) => {
  try {
    const { data: locations, error } = await supabaseAdmin
      .from('bus_locations')
      .select(`
        bus_id,
        trip_id,
        latitude,
        longitude,
        speed,
        heading,
        updated_at,
        bus:buses(id, bus_number, plate_number, status)
      `);

    if (error) throw error;

    return res.json({ success: true, data: locations });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to fetch live fleet.', error: error.message });
  }
});

export default router;

