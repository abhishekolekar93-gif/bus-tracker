import { Router } from 'express';
import { authenticateUser, requireRole } from '../middlewares/auth.js';
import { supabaseAdmin } from '../config/supabase.js';
import { verifyApprovedStudent } from '../utils/collegeAuth.js';
import { isMissingColumnError } from '../utils/pingOrdering.js';

const router = Router();

/**
 * POST /api/auth/verify-student
 * Validates Supabase Bearer token, checks verified email, exact college domain,
 * student registration & approval status, links auth_user_id on first login,
 * and returns the verified student profile.
 */
router.post('/verify-student', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        code: 'NO_TOKEN',
        message: 'Access denied. No authorization token provided.',
      });
    }

    const token = authHeader.split(' ')[1];
    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);

    if (authError || !user) {
      return res.status(401).json({
        success: false,
        code: 'INVALID_TOKEN',
        message: 'Invalid or expired token.',
      });
    }

    const result = await verifyApprovedStudent(user, { linkIfMissing: true });

    if (!result.ok) {
      return res.status(result.httpStatus).json({
        success: false,
        code: result.code,
        message: result.message,
      });
    }

    // Ensure profiles row exists with student role (never escalate admin/driver)
    const { data: existingProfile } = await supabaseAdmin
      .from('profiles')
      .select('id, role')
      .eq('id', user.id)
      .maybeSingle();

    if (!existingProfile) {
      await supabaseAdmin.from('profiles').insert([{
        id: user.id,
        email: result.student.official_email,
        full_name: result.student.full_name,
        role: 'student',
      }]);
    }

    return res.json({
      success: true,
      code: 'APPROVED',
      message: result.message,
      student: result.student,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      code: 'SERVER_ERROR',
      message: error.message || 'Failed to verify student login.',
    });
  }
});

/**
 * GET /api/auth/me
 * Retrieves the currently logged-in user profile, role, and driver status (if applicable).
 */
router.get('/me', authenticateUser, async (req, res) => {
  try {
    let driverData = null;

    if (req.user.role === 'driver') {
      const { data: driver } = await supabaseAdmin
        .from('drivers')
        .select('id, license_number, is_available')
        .eq('profile_id', req.user.id)
        .single();

      driverData = driver;
    }

    return res.json({
      success: true,
      user: {
        ...req.user,
        driver_info: driverData,
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch current user profile.',
      error: error.message,
    });
  }
});

/**
 * GET /api/auth/drivers
 * Admin-only endpoint: lists all registered drivers with profiles and active bus assignments.
 */
router.get('/drivers', authenticateUser, requireRole(['admin']), async (req, res) => {
  try {
    let { data: drivers, error } = await supabaseAdmin
      .from('drivers')
      .select(`
        id,
        driver_code,
        license_number,
        is_available,
        created_at,
        profile:profiles(id, email, full_name, phone_number, role),
        bus_assignments(
          id,
          is_active,
          bus:buses(id, bus_number, plate_number),
          route:routes(id, route_name)
        )
      `)
      .order('created_at', { ascending: false });

    if (isMissingColumnError(error)) {
      ({ data: drivers, error } = await supabaseAdmin
        .from('drivers')
        .select(`
          id,
          license_number,
          is_available,
          created_at,
          profile:profiles(id, email, full_name, phone_number, role),
          bus_assignments(
            id,
            is_active,
            bus:buses(id, bus_number, plate_number),
            route:routes(id, route_name)
          )
        `)
        .order('created_at', { ascending: false }));
    }

    if (error) throw error;

    const formatted = (drivers || []).map((d) => {
      const activeAssignment = (d.bus_assignments || []).find((a) => a.is_active) || null;
      return {
        id: d.id,
        driver_code: d.driver_code || null,
        license_number: d.license_number,
        is_available: d.is_available,
        created_at: d.created_at,
        profile: d.profile,
        assignment: activeAssignment
          ? {
              id: activeAssignment.id,
              bus_id: activeAssignment.bus?.id || null,
              bus_number: activeAssignment.bus?.bus_number || null,
              plate_number: activeAssignment.bus?.plate_number || null,
              route_id: activeAssignment.route?.id || null,
              route_name: activeAssignment.route?.route_name || null,
            }
          : null,
      };
    });

    return res.json({ success: true, data: formatted });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to fetch drivers.',
    });
  }
});

/**
 * POST /api/auth/register-driver
 * Admin-only endpoint: creates a pre-confirmed driver auth user, profile, drivers row,
 * and optional bus assignment without affecting the admin's browser session.
 */
router.post('/register-driver', authenticateUser, requireRole(['admin']), async (req, res) => {
  const {
    email,
    password,
    full_name,
    phone_number,
    license_number,
    driver_code,
    bus_id,
    route_id,
  } = req.body;

  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const cleanName = typeof full_name === 'string' ? full_name.trim() : '';
  const cleanLicense = typeof license_number === 'string' ? license_number.trim() : '';
  const cleanCode = typeof driver_code === 'string' && driver_code.trim() ? driver_code.trim() : null;

  if (!cleanEmail || !password || !cleanName || !cleanLicense) {
    return res.status(400).json({
      success: false,
      message: 'email, password, full_name, and license_number are required.',
    });
  }

  if (typeof password !== 'string' || password.length < 6) {
    return res.status(400).json({
      success: false,
      message: 'Password must be at least 6 characters.',
    });
  }

  let createdUserId = null;

  try {
    if (cleanCode) {
      const { data: existingCode, error: codeErr } = await supabaseAdmin
        .from('drivers')
        .select('id')
        .eq('driver_code', cleanCode)
        .maybeSingle();

      if (!isMissingColumnError(codeErr) && existingCode) {
        return res.status(409).json({
          success: false,
          message: `Driver ID '${cleanCode}' is already in use.`,
        });
      }
    }

    const { data: authData, error: authErr } = await supabaseAdmin.auth.admin.createUser({
      email: cleanEmail,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: cleanName,
        phone_number: phone_number?.trim() || null,
        driver_code: cleanCode,
        role: 'driver',
      },
    });

    if (authErr || !authData?.user) {
      const msg = authErr?.message || 'Failed to create driver auth account.';
      const isDup = /already\s+(been\s+)?registered|already\s+exists/i.test(msg);
      return res.status(isDup ? 409 : 400).json({
        success: false,
        message: msg,
      });
    }

    createdUserId = authData.user.id;

    const { error: profileErr } = await supabaseAdmin
      .from('profiles')
      .upsert(
        {
          id: createdUserId,
          email: cleanEmail,
          full_name: cleanName,
          phone_number: phone_number?.trim() || null,
          role: 'driver',
        },
        { onConflict: 'id' }
      );

    if (profileErr) throw profileErr;

    const baseDriver = {
      profile_id: createdUserId,
      license_number: cleanLicense,
      is_available: true,
    };

    let { data: driver, error: driverErr } = await supabaseAdmin
      .from('drivers')
      .insert([{ ...baseDriver, driver_code: cleanCode }])
      .select()
      .single();

    if (isMissingColumnError(driverErr)) {
      ({ data: driver, error: driverErr } = await supabaseAdmin
        .from('drivers')
        .insert([baseDriver])
        .select()
        .single());
    }

    if (driverErr) {
      if (driverErr.code === '23505') {
        throw Object.assign(new Error('Driver ID or account already exists.'), { statusCode: 409 });
      }
      throw driverErr;
    }

    // Optional bus assignment during driver registration
    let assignment = null;
    if (bus_id) {
      let targetRouteId = route_id || null;
      if (!targetRouteId) {
        const { data: existingBusAssign } = await supabaseAdmin
          .from('bus_assignments')
          .select('route_id')
          .eq('bus_id', bus_id)
          .eq('is_active', true)
          .order('assigned_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        targetRouteId = existingBusAssign?.route_id || null;
      }

      if (!targetRouteId) {
        throw Object.assign(
          new Error('A route is required when assigning a bus to a driver.'),
          { statusCode: 400 }
        );
      }

      await supabaseAdmin
        .from('bus_assignments')
        .update({ is_active: false })
        .eq('bus_id', bus_id);

      const { data: assignData, error: assignErr } = await supabaseAdmin
        .from('bus_assignments')
        .insert([{
          bus_id,
          driver_id: driver.id,
          route_id: targetRouteId,
          is_active: true,
        }])
        .select()
        .single();

      if (assignErr) throw assignErr;
      assignment = assignData;
    }

    return res.status(201).json({
      success: true,
      message: 'Driver registered successfully.',
      data: { ...driver, assignment },
    });
  } catch (error) {
    // Roll back the created auth user so failed registrations don't leave orphaned accounts.
    if (createdUserId) {
      await supabaseAdmin.auth.admin.deleteUser(createdUserId).catch(() => {});
    }

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Failed to register driver.',
    });
  }
});

export default router;

