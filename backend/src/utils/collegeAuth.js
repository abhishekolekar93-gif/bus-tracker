import { supabaseAdmin } from '../config/supabase.js';

export function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

export function getAllowedCollegeDomain() {
  return (process.env.ALLOWED_COLLEGE_DOMAIN || '')
    .trim()
    .toLowerCase()
    .replace(/^@/, '');
}

export function isEmailDomainAllowed(email) {
  const domain = getAllowedCollegeDomain();
  if (!domain) return false;
  const normalized = normalizeEmail(email);
  const parts = normalized.split('@');
  if (parts.length !== 2 || !parts[0]) return false;
  return parts[1] === domain;
}

export function isSupabaseUserEmailVerified(user) {
  if (!user) return false;
  return Boolean(
    user.email_confirmed_at ||
      user.confirmed_at ||
      user.user_metadata?.email_verified === true
  );
}

/**
 * Verifies an authenticated Supabase user against:
 * 1. Verified email
 * 2. Exact configured ALLOWED_COLLEGE_DOMAIN
 * 3. Pre-registered student record in public.students
 * 4. Not linked to a different auth_user_id
 * 5. status === 'approved'
 * Links auth_user_id on first approved login when linkIfMissing = true.
 */
export async function verifyApprovedStudent(authUser, { linkIfMissing = false } = {}) {
  const allowedDomain = getAllowedCollegeDomain();
  if (!allowedDomain) {
    return {
      ok: false,
      httpStatus: 500,
      code: 'DOMAIN_NOT_CONFIGURED',
      message: 'Server college email domain is not configured. Contact administration.',
    };
  }

  if (!authUser?.email || !isSupabaseUserEmailVerified(authUser)) {
    return {
      ok: false,
      httpStatus: 403,
      code: 'EMAIL_NOT_VERIFIED',
      message: 'Your email address is not verified.',
    };
  }

  const normalizedEmail = normalizeEmail(authUser.email);

  if (!isEmailDomainAllowed(normalizedEmail)) {
    return {
      ok: false,
      httpStatus: 403,
      code: 'WRONG_DOMAIN',
      message: 'Please use your official college email.',
    };
  }

  const { data: student, error: lookupErr } = await supabaseAdmin
    .from('students')
    .select('id, student_id, full_name, official_email, auth_user_id, status, created_at')
    .eq('official_email', normalizedEmail)
    .maybeSingle();

  if (lookupErr) {
    return {
      ok: false,
      httpStatus: 500,
      code: 'LOOKUP_ERROR',
      message: 'Failed to verify student registration.',
    };
  }

  if (!student) {
    return {
      ok: false,
      httpStatus: 403,
      code: 'UNREGISTERED',
      message: 'Your college email is not registered. Contact college administration.',
    };
  }

  if (student.auth_user_id && student.auth_user_id !== authUser.id) {
    return {
      ok: false,
      httpStatus: 403,
      code: 'AUTH_CONFLICT',
      message: 'This college email is already linked to a different account. Contact college administration.',
    };
  }

  // Ensure authUser.id is not linked to a different student record
  const { data: otherLinked } = await supabaseAdmin
    .from('students')
    .select('id')
    .eq('auth_user_id', authUser.id)
    .neq('id', student.id)
    .maybeSingle();

  if (otherLinked) {
    return {
      ok: false,
      httpStatus: 403,
      code: 'AUTH_CONFLICT',
      message: 'This Google account is already linked to a different student record.',
    };
  }

  if (student.status === 'pending') {
    return {
      ok: false,
      httpStatus: 403,
      code: 'PENDING',
      message: 'Your registration is awaiting approval.',
    };
  }

  if (student.status === 'rejected') {
    return {
      ok: false,
      httpStatus: 403,
      code: 'REJECTED',
      message: 'Your registration has not been approved.',
    };
  }

  if (student.status === 'disabled') {
    return {
      ok: false,
      httpStatus: 403,
      code: 'DISABLED',
      message: 'Your account access has been disabled.',
    };
  }

  if (student.status !== 'approved') {
    return {
      ok: false,
      httpStatus: 403,
      code: 'NOT_APPROVED',
      message: 'Your registration has not been approved.',
    };
  }

  let verifiedStudent = student;

  if (linkIfMissing && !student.auth_user_id) {
    const { data: linked, error: linkErr } = await supabaseAdmin
      .from('students')
      .update({ auth_user_id: authUser.id })
      .eq('id', student.id)
      .is('auth_user_id', null)
      .select('id, student_id, full_name, official_email, auth_user_id, status, created_at')
      .single();

    if (linkErr) {
      return {
        ok: false,
        httpStatus: 500,
        code: 'LINK_ERROR',
        message: 'Failed to link student account.',
      };
    }
    verifiedStudent = linked;
  }

  return {
    ok: true,
    httpStatus: 200,
    code: 'APPROVED',
    message: 'Login successful.',
    student: verifiedStudent,
  };
}
