import { Router } from 'express';
import { authenticateUser, requireRole } from '../middlewares/auth.js';
import { supabaseAdmin } from '../config/supabase.js';
import { distanceFromRouteKm, evaluateStopGeofences } from '../utils/geofence.js';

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
    const { trip_id, bus_id, latitude, longitude, speed = 0.0, heading = 0.0 } = req.body;

    if (!trip_id || !bus_id || latitude === undefined || longitude === undefined) {
      return res.status(400).json({
        success: false,
        message: 'Missing required parameters: trip_id, bus_id, latitude, and longitude.',
      });
    }

    // 1. Verify trip is currently in progress
    const { data: trip, error: tripError } = await supabaseAdmin
      .from('trips')
      .select('id, status, route_id, start_time')
      .eq('id', trip_id)
      .eq('status', 'in_progress')
      .single();

    if (tripError || !trip) {
      return res.status(400).json({
        success: false,
        message: 'Cannot update location: Trip is not active or does not exist.',
      });
    }

    const lat = parseFloat(latitude);
    const lng = parseFloat(longitude);
    const spd = parseFloat(speed || 0);
    const hdg = parseFloat(heading || 0);
    const timestamp = new Date().toISOString();

    // 2. If admin reassigned this bus AFTER the trip started, use the new route; otherwise use trip.route_id
    const { data: activeAssignment } = await supabaseAdmin
      .from('bus_assignments')
      .select('route_id, assigned_at')
      .eq('bus_id', bus_id)
      .eq('is_active', true)
      .order('assigned_at', { ascending: false })
      .limit(1)
      .maybeSingle();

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

    const distanceKm = distanceFromRouteKm(lat, lng, stops || []);
    const stopGeofence = evaluateStopGeofences(lat, lng, stops || []);
    const hasStops = (stops || []).length > 0;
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
        message: `Outside ${GEOFENCE_RADIUS_KM} km geofence (${distanceKm.toFixed(2)} km). Location sharing automatically turned off.`,
      });
    }

    // 4. Upsert into bus_locations (1 row per bus, live coordinate)
    const { error: liveError } = await supabaseAdmin
      .from('bus_locations')
      .upsert(
        {
          bus_id,
          trip_id,
          latitude: lat,
          longitude: lng,
          speed: spd,
          heading: hdg,
          updated_at: timestamp,
        },
        { onConflict: 'bus_id' }
      );

    if (liveError) throw liveError;

    // 5. Append to historical audit trail
    await supabaseAdmin
      .from('location_history')
      .insert([{
        trip_id,
        bus_id,
        latitude: lat,
        longitude: lng,
        speed: spd,
        heading: hdg,
        recorded_at: timestamp,
      }]);

    return res.json({
      success: true,
      shared: true,
      geofence_active: true,
      inside_geofence: true,
      distance_km: Number(distanceKm.toFixed(2)),
      max_radius_km: GEOFENCE_RADIUS_KM,
      route_id: effectiveRouteId,
      stop_geofence: stopGeofence,
      message: 'Location updated successfully.',
      data: {
        bus_id,
        latitude: lat,
        longitude: lng,
        updated_at: timestamp,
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

