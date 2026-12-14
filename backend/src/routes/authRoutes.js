import { Router } from 'express';
import { authenticateUser, requireRole } from '../middlewares/auth.js';
import { supabaseAdmin } from '../config/supabase.js';
import { verifyApprovedStudent } from '../utils/collegeAuth.js';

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
 * POST /api/auth/register-driver
 * Admin-only endpoint: creates a pre-confirmed driver auth user, profile, and drivers row
 * without affecting the admin's browser session or requiring email confirmation.
 */
router.post('/register-driver', authenticateUser, requireRole(['admin']), async (req, res) => {
  const { email, password, full_name, phone_number, license_number } = req.body;

  if (!email || !password || !full_name || !license_number) {
    return res.status(400).json({
      success: false,
      message: 'email, password, full_name, and license_number are required.',
    });
  }

  let createdUserId = null;

  try {
    const { data: authData, error: authErr } = await supabaseAdmin.auth.admin.createUser({
      email: email.trim(),
      password,
      email_confirm: true,
      user_metadata: {
        full_name: full_name.trim(),
        phone_number: phone_number?.trim() || null,
        role: 'driver',
      },
    });

    if (authErr || !authData?.user) {
      return res.status(400).json({
        success: false,
        message: authErr?.message || 'Failed to create driver auth account.',
      });
    }

    createdUserId = authData.user.id;

    const { error: profileErr } = await supabaseAdmin
      .from('profiles')
      .upsert(
        {
          id: createdUserId,
          email: email.trim(),
          full_name: full_name.trim(),
          phone_number: phone_number?.trim() || null,
          role: 'driver',
        },
        { onConflict: 'id' }
      );

    if (profileErr) throw profileErr;

    const { data: driver, error: driverErr } = await supabaseAdmin
      .from('drivers')
      .insert([
        {
          profile_id: createdUserId,
          license_number: license_number.trim(),
          is_available: true,
        },
      ])
      .select()
      .single();

    if (driverErr) throw driverErr;

    return res.status(201).json({
      success: true,
      message: 'Driver registered successfully.',
      data: driver,
    });
  } catch (error) {
    // Roll back the created auth user so failed registrations don't leave orphaned accounts.
    if (createdUserId) {
      await supabaseAdmin.auth.admin.deleteUser(createdUserId).catch(() => {});
    }

    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to register driver.',
    });
  }
});

export default router;

