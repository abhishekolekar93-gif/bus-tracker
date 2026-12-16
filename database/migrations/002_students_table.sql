-- =====================================================================
-- MIGRATION 002: COLLEGE-ONLY STUDENT REGISTRATION & APPROVAL
-- Run this script in Supabase Dashboard -> SQL Editor -> Run
-- =====================================================================

-- 1. Student approval status enum
DO $$ BEGIN
    CREATE TYPE student_status AS ENUM ('pending', 'approved', 'rejected', 'disabled');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- 2. Students table
CREATE TABLE IF NOT EXISTS public.students (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL,
    official_email TEXT UNIQUE NOT NULL,
    auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
    status student_status NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT students_email_normalized CHECK (official_email = lower(btrim(official_email)))
);

CREATE INDEX IF NOT EXISTS idx_students_official_email ON public.students (official_email);
CREATE INDEX IF NOT EXISTS idx_students_auth_user_id ON public.students (auth_user_id);
CREATE INDEX IF NOT EXISTS idx_students_status ON public.students (status);

-- 3. Normalize email & maintain updated_at automatically
CREATE OR REPLACE FUNCTION public.normalize_student_record()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.student_id := btrim(NEW.student_id);
    NEW.full_name := btrim(NEW.full_name);
    NEW.official_email := lower(btrim(NEW.official_email));
    NEW.updated_at := timezone('utc'::text, now());
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_normalize_student_record ON public.students;
CREATE TRIGGER trg_normalize_student_record
    BEFORE INSERT OR UPDATE ON public.students
    FOR EACH ROW EXECUTE FUNCTION public.normalize_student_record();

-- 4. Prevent non-admin users from changing their own role in public.profiles
CREATE OR REPLACE FUNCTION public.prevent_non_admin_role_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
        IF auth.uid() IS NOT NULL AND public.get_auth_role() <> 'admin' THEN
            RAISE EXCEPTION 'Only administrators may modify user roles.';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_non_admin_role_change ON public.profiles;
CREATE TRIGGER trg_prevent_non_admin_role_change
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.prevent_non_admin_role_change();

-- 5. Row Level Security (RLS) on public.students
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins have full access to students" ON public.students;
CREATE POLICY "Admins have full access to students"
ON public.students FOR ALL TO authenticated
USING (public.get_auth_role() = 'admin')
WITH CHECK (public.get_auth_role() = 'admin');

DROP POLICY IF EXISTS "Students can view only their own record" ON public.students;
CREATE POLICY "Students can view only their own record"
ON public.students FOR SELECT TO authenticated
USING (auth_user_id = auth.uid());

-- 6. Table privileges
GRANT ALL ON TABLE public.students TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.students TO authenticated;
