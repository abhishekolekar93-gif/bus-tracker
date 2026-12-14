import { supabaseAdmin } from '../config/supabase.js';
import { verifyApprovedStudent } from '../utils/collegeAuth.js';

/**
 * Authentication Middleware:
 * Extracts Bearer token from Authorization header, validates the Supabase JWT,
 * attaches the authenticated user profile & role to `req.user`,
 * and rechecks student approval status on every protected request for students.
 */
export const authenticateUser = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        message: 'Access denied. No authorization token provided.',
      });
    }

    const token = authHeader.split(' ')[1];

    // Verify token using Supabase Auth
    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);

    if (authError || !user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired token.',
        error: authError?.message,
      });
    }

    // Fetch user's profile to retrieve their role
    const { data: profile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('id, email, full_name, role, phone_number')
      .eq('id', user.id)
      .single();

    if (profileError || !profile) {
      return res.status(403).json({
        success: false,
        message: 'User profile not found. Please complete registration.',
      });
    }

    // Enforce college domain & approved student check on every protected request
    if (profile.role === 'student') {
      const check = await verifyApprovedStudent(user, { linkIfMissing: false });
      if (!check.ok) {
        return res.status(check.httpStatus).json({
          success: false,
          code: check.code,
          message: check.message,
        });
      }
      req.student = check.student;
    }

    req.authUser = user;
    req.user = profile;
    next();
  } catch (err) {
    console.error('Auth Middleware Error:', err);
    return res.status(500).json({
      success: false,
      message: 'Internal server error during authentication.',
    });
  }
};

/**
 * Role-Based Access Control (RBAC) Middleware:
 * Ensures the authenticated user possesses one of the allowed roles.
 */
export const requireRole = (allowedRoles = []) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required before checking permissions.',
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Forbidden: This action requires one of the following roles: [${allowedRoles.join(', ')}]. Your role is '${req.user.role}'.`,
      });
    }

    next();
  };
};
