import { Router } from 'express';
import { authenticateUser, requireRole } from '../middlewares/auth.js';
import { supabaseAdmin } from '../config/supabase.js';
import { isMissingColumnError } from '../utils/pingOrdering.js';

const router = Router();

/**
 * GET /api/trips/active
 * View all currently running in-progress trips with bus and route details.
 * Accessible to Students, Drivers, and Admins.
 */
router.get('/active', authenticateUser, async (req, res) => {
  try {
    let { data: activeTrips, error } = await supabaseAdmin
      .from('trips')
      .select(`
        id,
        status,
        current_stop_order,
        last_stop_id,
        start_time,
        bus:buses(id, bus_number, plate_number),
        route:routes(id, route_name, start_point, end_point),
        driver:drivers(
          id,
          profile:profiles(full_name, phone_number)
        )
      `)
      .eq('status', 'in_progress');

    if (isMissingColumnError(error)) {
      ({ data: activeTrips, error } = await supabaseAdmin
        .from('trips')
        .select(`
          id,
          status,
          start_time,
          bus:buses(id, bus_number, plate_number),
          route:routes(id, route_name, start_point, end_point),
          driver:drivers(
            id,
            profile:profiles(full_name, phone_number)
          )
        `)
        .eq('status', 'in_progress'));
    }

    if (error) throw error;

    return res.json({ success: true, data: activeTrips });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to fetch active trips.', error: error.message });
  }
});

/**
 * GET /api/trips/my-current
 * Driver endpoint: Fetches active trip for the logged-in driver.
 */
router.get('/my-current', authenticateUser, requireRole(['driver']), async (req, res) => {
  try {
    // 1. Find driver id for current user
    const { data: driver, error: driverErr } = await supabaseAdmin
      .from('drivers')
      .select('id')
      .eq('profile_id', req.user.id)
      .single();

    if (driverErr || !driver) {
      return res.status(404).json({ success: false, message: 'Driver profile not registered.' });
    }

    // 2. Query for active in_progress trip
    let { data: currentTrip, error: tripErr } = await supabaseAdmin
      .from('trips')
      .select(`
        id,
        status,
        current_stop_order,
        last_stop_id,
        start_time,
        bus:buses(id, bus_number, plate_number),
        route:routes(id, route_name, start_point, end_point, bus_stops(*))
      `)
      .eq('driver_id', driver.id)
      .eq('status', 'in_progress')
      .maybeSingle();

    if (isMissingColumnError(tripErr)) {
      ({ data: currentTrip } = await supabaseAdmin
        .from('trips')
        .select(`
          id,
          status,
          start_time,
          bus:buses(id, bus_number, plate_number),
          route:routes(id, route_name, start_point, end_point, bus_stops(*))
        `)
        .eq('driver_id', driver.id)
        .eq('status', 'in_progress')
        .maybeSingle());
    }

    // 3. Query assigned bus & route (newest first, limit 1) even if no trip is currently in progress
    const { data: assignment } = await supabaseAdmin
      .from('bus_assignments')
      .select(`
        id,
        bus:buses(id, bus_number, plate_number, status),
        route:routes(id, route_name, start_point, end_point, bus_stops(*))
      `)
      .eq('driver_id', driver.id)
      .eq('is_active', true)
      .order('assigned_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    return res.json({
      success: true,
      data: {
        active_trip: currentTrip || null,
        assignment: assignment || null,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to fetch driver status.', error: error.message });
  }
});

/**
 * POST /api/trips/start
 * Driver starts a trip using their admin-assigned bus and route from bus_assignments.
 * Sets trip status to 'in_progress', updates bus status to 'active'.
 */
router.post('/start', authenticateUser, requireRole(['driver']), async (req, res) => {
  try {
    // 1. Get driver id
    const { data: driver, error: driverErr } = await supabaseAdmin
      .from('drivers')
      .select('id')
      .eq('profile_id', req.user.id)
      .single();

    if (driverErr || !driver) {
      return res.status(404).json({ success: false, message: 'Driver profile not found.' });
    }

    // 2. Look up the driver's active bus assignment (ignore bus_id/route_id from request)
    const { data: assignment, error: assignErr } = await supabaseAdmin
      .from('bus_assignments')
      .select('bus_id, route_id')
      .eq('driver_id', driver.id)
      .eq('is_active', true)
      .order('assigned_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (assignErr) throw assignErr;

    if (!assignment?.bus_id || !assignment?.route_id) {
      return res.status(400).json({
        success: false,
        message: 'No bus assigned to you. Ask the admin to assign a bus and route.',
      });
    }

    const { bus_id, route_id } = assignment;

    // 3. Ensure no active trip already exists for this driver
    const { data: existingTrip } = await supabaseAdmin
      .from('trips')
      .select('id')
      .eq('driver_id', driver.id)
      .eq('status', 'in_progress')
      .maybeSingle();

    if (existingTrip) {
      return res.status(400).json({
        success: false,
        message: 'You already have an active trip in progress. Please complete it first.',
        trip_id: existingTrip.id,
      });
    }

    // 4. Ensure this bus does not already have a live trip by another driver
    const { data: activeBusTrip } = await supabaseAdmin
      .from('trips')
      .select('id')
      .eq('bus_id', bus_id)
      .eq('status', 'in_progress')
      .maybeSingle();

    if (activeBusTrip) {
      return res.status(409).json({
        success: false,
        message: 'This bus already has an active trip in progress.',
        trip_id: activeBusTrip.id,
      });
    }

    // 3. Create trip record
    const baseTrip = {
      bus_id,
      driver_id: driver.id,
      route_id,
      status: 'in_progress',
      start_time: new Date().toISOString(),
    };

    let { data: newTrip, error: tripErr } = await supabaseAdmin
      .from('trips')
      .insert([{ ...baseTrip, current_stop_order: 0, last_stop_id: null }])
      .select()
      .single();

    if (isMissingColumnError(tripErr)) {
      ({ data: newTrip, error: tripErr } = await supabaseAdmin
        .from('trips')
        .insert([baseTrip])
        .select()
        .single());
    }

    if (tripErr) {
      if (tripErr.code === '23505') {
        return res.status(409).json({
          success: false,
          message: 'An active trip is already in progress for this bus or driver.',
        });
      }
      throw tripErr;
    }

    // 4. Mark bus status as active
    await supabaseAdmin
      .from('buses')
      .update({ status: 'active' })
      .eq('id', bus_id);

    return res.status(201).json({
      success: true,
      message: 'Trip started successfully. GPS location sharing is now active.',
      data: newTrip,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to start trip.', error: error.message });
  }
});

/**
 * POST /api/trips/end
 * Driver ends an active trip.
 * Sets trip status to 'completed', updates bus status to 'inactive'.
 */
router.post('/end', authenticateUser, requireRole(['driver', 'admin']), async (req, res) => {
  try {
    const { trip_id } = req.body;

    if (!trip_id) {
      return res.status(400).json({ success: false, message: 'trip_id is required.' });
    }

    // 1. Fetch trip to verify ownership and get bus_id
    const { data: trip, error: fetchErr } = await supabaseAdmin
      .from('trips')
      .select('id, bus_id, driver_id, status')
      .eq('id', trip_id)
      .single();

    if (fetchErr || !trip) {
      return res.status(404).json({ success: false, message: 'Trip not found.' });
    }

    if (req.user.role === 'driver') {
      const { data: driver } = await supabaseAdmin
        .from('drivers')
        .select('id')
        .eq('profile_id', req.user.id)
        .maybeSingle();

      if (!driver || trip.driver_id !== driver.id) {
        return res.status(403).json({
          success: false,
          message: 'Forbidden: You can only end your own trip.',
        });
      }
    }

    if (trip.status !== 'in_progress') {
      return res.status(400).json({ success: false, message: `Trip is already marked as ${trip.status}.` });
    }

    // 2. Update trip status to completed
    const { data: updatedTrip, error: updateErr } = await supabaseAdmin
      .from('trips')
      .update({
        status: 'completed',
        end_time: new Date().toISOString(),
      })
      .eq('id', trip_id)
      .select()
      .single();

    if (updateErr) throw updateErr;

    // 3. Update bus status to inactive & clear live marker so no ghost marker remains
    await Promise.all([
      supabaseAdmin.from('buses').update({ status: 'inactive' }).eq('id', trip.bus_id),
      supabaseAdmin.from('bus_locations').delete().eq('bus_id', trip.bus_id),
    ]);

    return res.json({
      success: true,
      message: 'Trip ended successfully. GPS location sharing stopped.',
      data: updatedTrip,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to end trip.', error: error.message });
  }
});

export default router;

