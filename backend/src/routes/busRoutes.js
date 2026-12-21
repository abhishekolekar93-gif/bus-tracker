import { Router } from 'express';
import { authenticateUser, requireRole } from '../middlewares/auth.js';
import { supabaseAdmin } from '../config/supabase.js';

const router = Router();

/**
 * GET /api/buses
 * View all buses with their status, active assignments, and current route.
 * Accessible to all authenticated users (Students, Drivers, Admins).
 */
router.get('/', authenticateUser, async (req, res) => {
  try {
    const { data: buses, error } = await supabaseAdmin
      .from('buses')
      .select(`
        id,
        bus_number,
        plate_number,
        capacity,
        status,
        created_at,
        bus_assignments!bus_assignments_bus_id_fkey(
          id,
          is_active,
          driver:drivers(
            id,
            license_number,
            profile:profiles(full_name, phone_number)
          ),
          route:routes(
            id,
            route_name,
            start_point,
            end_point
          )
        )
      `)
      .order('bus_number', { ascending: true });

    if (error) throw error;

    // Filter to attach only active assignment
    const formattedBuses = buses.map((bus) => {
      const activeAssignment = bus.bus_assignments?.find((a) => a.is_active);
      return {
        id: bus.id,
        bus_number: bus.bus_number,
        plate_number: bus.plate_number,
        capacity: bus.capacity,
        status: bus.status,
        created_at: bus.created_at,
        assigned_driver: activeAssignment?.driver?.profile?.full_name || null,
        assigned_driver_id: activeAssignment?.driver?.id || null,
        driver_phone: activeAssignment?.driver?.profile?.phone_number || null,
        route_name: activeAssignment?.route?.route_name || null,
        route_id: activeAssignment?.route?.id || null,
        assignment_id: activeAssignment?.id || null,
      };
    });

    return res.json({ success: true, data: formattedBuses });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to retrieve buses.', error: error.message });
  }
});

/**
 * GET /api/buses/:id
 * Get single bus details with complete route and active trip info.
 */
router.get('/:id', authenticateUser, async (req, res) => {
  try {
    const { id } = req.params;

    const { data: bus, error } = await supabaseAdmin
      .from('buses')
      .select(`
        *,
        bus_assignments(
          id,
          is_active,
          driver:drivers(id, license_number, profile:profiles(full_name, phone_number)),
          route:routes(id, route_name, start_point, end_point, bus_stops(*))
        ),
        bus_locations(*)
      `)
      .eq('id', id)
      .single();

    if (error || !bus) {
      return res.status(404).json({ success: false, message: 'Bus not found.' });
    }

    return res.json({ success: true, data: bus });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to retrieve bus details.', error: error.message });
  }
});

/**
 * POST /api/buses
 * Create a new bus. (Admin only)
 */
router.post('/', authenticateUser, requireRole(['admin']), async (req, res) => {
  try {
    const { bus_number, plate_number, capacity, status } = req.body;

    if (!bus_number || !plate_number) {
      return res.status(400).json({ success: false, message: 'Bus number and plate number are required.' });
    }

    const { data, error } = await supabaseAdmin
      .from('buses')
      .insert([{
        bus_number,
        plate_number,
        capacity: capacity || 40,
        status: status || 'inactive',
      }])
      .select()
      .single();

    if (error) throw error;

    return res.status(201).json({ success: true, message: 'Bus created successfully.', data });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to create bus.', error: error.message });
  }
});

/**
 * PUT /api/buses/:id
 * Update bus details. (Admin only)
 */
router.put('/:id', authenticateUser, requireRole(['admin']), async (req, res) => {
  try {
    const { id } = req.params;
    const { bus_number, plate_number, capacity, status } = req.body;

    const { data, error } = await supabaseAdmin
      .from('buses')
      .update({ bus_number, plate_number, capacity, status })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;

    return res.json({ success: true, message: 'Bus updated successfully.', data });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to update bus.', error: error.message });
  }
});

/**
 * DELETE /api/buses/:id
 * Delete a bus. (Admin only)
 */
router.delete('/:id', authenticateUser, requireRole(['admin']), async (req, res) => {
  try {
    const { id } = req.params;

    const { error } = await supabaseAdmin
      .from('buses')
      .delete()
      .eq('id', id);

    if (error) throw error;

    return res.json({ success: true, message: 'Bus deleted successfully.' });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to delete bus.', error: error.message });
  }
});

/**
 * POST /api/buses/:id/assign
 * Assign a driver and route to a bus. (Admin only)
 */
router.post('/:id/assign', authenticateUser, requireRole(['admin']), async (req, res) => {
  try {
    const { id: bus_id } = req.params;
    const { driver_id, route_id } = req.body;

    if (!driver_id || !route_id) {
      return res.status(400).json({ success: false, message: 'driver_id and route_id are required.' });
    }

    // Deactivate existing active assignments for this bus and for this driver
    await Promise.all([
      supabaseAdmin
        .from('bus_assignments')
        .update({ is_active: false })
        .eq('bus_id', bus_id),
      supabaseAdmin
        .from('bus_assignments')
        .update({ is_active: false })
        .eq('driver_id', driver_id),
    ]);

    // Create new active assignment
    const { data, error } = await supabaseAdmin
      .from('bus_assignments')
      .insert([{
        bus_id,
        driver_id,
        route_id,
        is_active: true,
      }])
      .select()
      .single();

    if (error) throw error;

    return res.status(201).json({ success: true, message: 'Driver and route assigned successfully.', data });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to assign driver/route.', error: error.message });
  }
});

export default router;

