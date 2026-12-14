import { Router } from 'express';
import { authenticateUser, requireRole } from '../middlewares/auth.js';
import { supabaseAdmin } from '../config/supabase.js';

const router = Router();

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
    const { stop_name, latitude, longitude, stop_order, estimated_arrival_minutes } = req.body;

    if (!stop_name || latitude === undefined || longitude === undefined || !stop_order) {
      return res.status(400).json({
        success: false,
        message: 'stop_name, latitude, longitude, and stop_order are required.',
      });
    }

    const { data, error } = await supabaseAdmin
      .from('bus_stops')
      .insert([{
        route_id,
        stop_name,
        latitude: parseFloat(latitude),
        longitude: parseFloat(longitude),
        stop_order: parseInt(stop_order, 10),
        estimated_arrival_minutes: parseInt(estimated_arrival_minutes || 0, 10),
      }])
      .select()
      .single();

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
    const { stop_name, latitude, longitude, stop_order, estimated_arrival_minutes } = req.body;

    if (!stop_name || latitude === undefined || longitude === undefined || !stop_order) {
      return res.status(400).json({
        success: false,
        message: 'stop_name, latitude, longitude, and stop_order are required.',
      });
    }

    const { data, error } = await supabaseAdmin
      .from('bus_stops')
      .update({
        stop_name,
        latitude: parseFloat(latitude),
        longitude: parseFloat(longitude),
        stop_order: parseInt(stop_order, 10),
        estimated_arrival_minutes: parseInt(estimated_arrival_minutes || 0, 10),
      })
      .eq('id', stopId)
      .select()
      .single();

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

