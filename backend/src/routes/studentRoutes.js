import { Router } from 'express';
import { authenticateUser, requireRole } from '../middlewares/auth.js';
import { supabaseAdmin } from '../config/supabase.js';
import {
  getAllowedCollegeDomain,
  isEmailDomainAllowed,
  normalizeEmail,
} from '../utils/collegeAuth.js';

const router = Router();
const VALID_STATUSES = ['pending', 'approved', 'rejected', 'disabled'];

/**
 * GET /api/students
 * Admin only: list all registered students with optional search & status filter.
 */
router.get('/', authenticateUser, requireRole(['admin']), async (req, res) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('students')
      .select('id, student_id, full_name, official_email, auth_user_id, status, created_at, updated_at')
      .order('created_at', { ascending: false });

    if (error) throw error;

    return res.json({
      success: true,
      allowed_domain: getAllowedCollegeDomain() || null,
      data: data || [],
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to load students.',
    });
  }
});

/**
 * POST /api/students
 * Admin only: register a single student, automatically create their Supabase Auth user,
 * link the generated Auth UUID in `students`, ensure `profiles` role is `student`,
 * and send a password setup invitation email.
 */
router.post('/', authenticateUser, requireRole(['admin']), async (req, res) => {
  let createdUserId = null;

  try {
    const allowedDomain = getAllowedCollegeDomain();
    if (!allowedDomain) {
      return res.status(500).json({
        success: false,
        message: 'ALLOWED_COLLEGE_DOMAIN is not configured on the backend.',
      });
    }

    const { student_id, full_name, official_email, status = 'approved' } = req.body;
    const cleanId = typeof student_id === 'string' ? student_id.trim() : '';
    const cleanName = typeof full_name === 'string' ? full_name.trim() : '';
    const cleanEmail = normalizeEmail(official_email);

    if (!cleanId || !cleanName || !cleanEmail) {
      return res.status(400).json({
        success: false,
        message: 'Student ID / USN, Full Name, and Official College Email are required.',
      });
    }

    if (!isEmailDomainAllowed(cleanEmail)) {
      return res.status(400).json({
        success: false,
        message: `Email must belong to the configured college domain (@${allowedDomain}).`,
      });
    }

    // Check duplicate USN
    const { data: existingById, error: idCheckErr } = await supabaseAdmin
      .from('students')
      .select('id')
      .eq('student_id', cleanId)
      .maybeSingle();

    if (idCheckErr) throw idCheckErr;
    if (existingById) {
      return res.status(409).json({
        success: false,
        message: 'A student with this Student ID / USN already exists.',
      });
    }

    // Check duplicate official email
    const { data: existingByEmail, error: emailCheckErr } = await supabaseAdmin
      .from('students')
      .select('id')
      .eq('official_email', cleanEmail)
      .maybeSingle();

    if (emailCheckErr) throw emailCheckErr;
    if (existingByEmail) {
      return res.status(409).json({
        success: false,
        message: 'A student with this official college email already exists.',
      });
    }

    const targetStatus = VALID_STATUSES.includes(status) ? status : 'pending';

    // Create Supabase Auth user (no shared default password; email confirmed for student login)
    const { data: authData, error: authErr } = await supabaseAdmin.auth.admin.createUser({
      email: cleanEmail,
      email_confirm: true,
      user_metadata: {
        full_name: cleanName,
        student_id: cleanId,
        role: 'student',
      },
    });

    if (authErr || !authData?.user?.id) {
      const msg = authErr?.message || 'Failed to create student authentication account.';
      const isDuplicateAuth = /already\s+(been\s+)?registered|already\s+exists/i.test(msg);
      return res.status(isDuplicateAuth ? 409 : 400).json({
        success: false,
        message: isDuplicateAuth
          ? 'An authentication account with this email already exists.'
          : `Authentication account creation failed: ${msg}`,
      });
    }

    createdUserId = authData.user.id;

    // Ensure profiles row exists with 'student' role
    const { error: profileErr } = await supabaseAdmin
      .from('profiles')
      .upsert(
        {
          id: createdUserId,
          email: cleanEmail,
          full_name: cleanName,
          role: 'student',
        },
        { onConflict: 'id' }
      );

    if (profileErr) {
      throw new Error(`Failed to assign student role profile: ${profileErr.message}`);
    }

    // Insert student record linked to the generated Auth UUID
    const { data, error: insertErr } = await supabaseAdmin
      .from('students')
      .insert([{
        student_id: cleanId,
        full_name: cleanName,
        official_email: cleanEmail,
        auth_user_id: createdUserId,
        status: targetStatus,
      }])
      .select('id, student_id, full_name, official_email, auth_user_id, status, created_at')
      .single();

    if (insertErr) {
      if (insertErr.code === '23505') {
        throw Object.assign(
          new Error('A student with this Student ID or official email already exists.'),
          { statusCode: 409 }
        );
      }
      throw new Error(`Database insertion failed: ${insertErr.message}`);
    }

    // Send secure password setup invitation to the student's official email
    const resetOptions = process.env.STUDENT_PASSWORD_RESET_REDIRECT_URL
      ? { redirectTo: process.env.STUDENT_PASSWORD_RESET_REDIRECT_URL }
      : undefined;

    const { error: inviteErr } = await supabaseAdmin.auth.resetPasswordForEmail(
      cleanEmail,
      resetOptions
    );

    if (inviteErr) {
      return res.status(201).json({
        success: true,
        invitation_sent: false,
        invitation_error: inviteErr.message,
        message: `Student registered and Auth account created, but password setup invitation email failed: ${inviteErr.message}`,
        data,
      });
    }

    return res.status(201).json({
      success: true,
      invitation_sent: true,
      message: 'Student registered, Auth account created, and password setup invitation sent.',
      data,
    });
  } catch (error) {
    // Clean up newly created Auth user if profile/database insertion failed
    if (createdUserId) {
      await supabaseAdmin.auth.admin.deleteUser(createdUserId).catch(() => {});
    }

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Failed to add student.',
    });
  }
});

/**
 * POST /api/students/import
 * Admin only: bulk import student rows parsed from CSV.
 * Body: { students: [{ student_id, full_name, official_email, status? }] }
 */
router.post('/import', authenticateUser, requireRole(['admin']), async (req, res) => {
  try {
    const allowedDomain = getAllowedCollegeDomain();
    if (!allowedDomain) {
      return res.status(500).json({
        success: false,
        message: 'ALLOWED_COLLEGE_DOMAIN is not configured on the backend.',
      });
    }

    const rows = Array.isArray(req.body?.students) ? req.body.students : [];
    if (rows.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No student rows provided for import.',
      });
    }

    const inserted = [];
    const skipped = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const cleanId = String(row.student_id || '').trim();
      const cleanName = String(row.full_name || '').trim();
      const cleanEmail = normalizeEmail(row.official_email);
      const targetStatus = VALID_STATUSES.includes(row.status) ? row.status : 'approved';

      if (!cleanId || !cleanName || !cleanEmail) {
        skipped.push({ row: i + 1, reason: 'Missing student_id, full_name, or official_email' });
        continue;
      }

      if (!isEmailDomainAllowed(cleanEmail)) {
        skipped.push({
          row: i + 1,
          email: cleanEmail,
          reason: `Wrong email domain (must be @${allowedDomain})`,
        });
        continue;
      }

      const { data, error } = await supabaseAdmin
        .from('students')
        .insert([{
          student_id: cleanId,
          full_name: cleanName,
          official_email: cleanEmail,
          status: targetStatus,
        }])
        .select('id, student_id, full_name, official_email, status')
        .single();

      if (error) {
        skipped.push({
          row: i + 1,
          email: cleanEmail,
          reason: error.code === '23505' ? 'Duplicate student_id or email' : error.message,
        });
      } else {
        inserted.push(data);
      }
    }

    return res.status(201).json({
      success: true,
      message: `Imported ${inserted.length} student(s); skipped ${skipped.length}.`,
      inserted_count: inserted.length,
      skipped_count: skipped.length,
      skipped,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || 'CSV import failed.',
    });
  }
});

/**
 * PATCH /api/students/:id/status
 * Admin only: approve, reject, disable, or set pending.
 */
router.patch('/:id/status', authenticateUser, requireRole(['admin']), async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!VALID_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status. Allowed values: ${VALID_STATUSES.join(', ')}.`,
      });
    }

    const { data, error } = await supabaseAdmin
      .from('students')
      .update({ status })
      .eq('id', id)
      .select('id, student_id, full_name, official_email, auth_user_id, status, created_at')
      .single();

    if (error || !data) {
      return res.status(404).json({
        success: false,
        message: 'Student record not found.',
      });
    }

    return res.json({
      success: true,
      message: `Student status updated to ${status}.`,
      data,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to update student status.',
    });
  }
});

/**
 * DELETE /api/students/:id
 * Admin only: delete a student record.
 */
router.delete('/:id', authenticateUser, requireRole(['admin']), async (req, res) => {
  try {
    const { id } = req.params;
    const { error } = await supabaseAdmin.from('students').delete().eq('id', id);
    if (error) throw error;

    return res.json({ success: true, message: 'Student removed successfully.' });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to delete student.',
    });
  }
});

export default router;
