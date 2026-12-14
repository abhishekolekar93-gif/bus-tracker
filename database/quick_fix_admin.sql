-- =====================================================================
-- QUICK FIX: FIX RECURSION TRIGGER & CREATE ADMIN ACCOUNT DIRECTLY
-- Run this entire script in Supabase Dashboard -> SQL Editor -> Run
-- =====================================================================

-- 1. Ensure required extensions exist
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 2. Make sure user_role enum exists
DO $$ BEGIN
    CREATE TYPE user_role AS ENUM ('admin', 'driver', 'student');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- 3. Make sure profiles table exists
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    full_name TEXT NOT NULL,
    phone_number TEXT,
    role user_role NOT NULL DEFAULT 'student',
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 4. Fix handle_new_user trigger to never fail or block user creation
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER 
LANGUAGE plpgsql 
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.profiles (id, email, full_name, phone_number, role)
    VALUES (
        NEW.id,
        NEW.email,
        COALESCE(NEW.raw_user_meta_data->>'full_name', 'New User'),
        NEW.raw_user_meta_data->>'phone_number',
        CASE 
            WHEN NEW.raw_user_meta_data->>'role' = 'admin' THEN 'admin'::public.user_role
            WHEN NEW.raw_user_meta_data->>'role' = 'driver' THEN 'driver'::public.user_role
            ELSE 'student'::public.user_role
        END
    )
    ON CONFLICT (id) DO UPDATE SET
        email = EXCLUDED.email,
        full_name = EXCLUDED.full_name,
        role = CASE 
            WHEN EXCLUDED.role = 'admin' THEN 'admin'::public.user_role 
            ELSE profiles.role 
        END;
    RETURN NEW;
EXCEPTION
    WHEN OTHERS THEN
        RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 5. Fix RLS recursion on public.profiles
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public profiles are viewable by authenticated users" ON public.profiles;
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
DROP POLICY IF EXISTS "Admins have full access to profiles" ON public.profiles;
DROP POLICY IF EXISTS "Profiles are viewable by authenticated users" ON public.profiles;
DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;

CREATE POLICY "Profiles are viewable by authenticated users"
ON public.profiles FOR SELECT TO authenticated USING (true);

CREATE POLICY "Users can insert own profile"
ON public.profiles FOR INSERT TO authenticated WITH CHECK (id = auth.uid());

CREATE POLICY "Users can update own profile"
ON public.profiles FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid());

-- 6. Helper function to inspect the caller's role safely
CREATE OR REPLACE FUNCTION public.get_auth_role()
RETURNS user_role
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $$
    SELECT role FROM public.profiles WHERE id = auth.uid();
$$;

-- 7. Directly create or update the Admin account: admin@college.edu.in with password: admin123
DO $$
DECLARE
    new_user_id UUID := gen_random_uuid();
    existing_user_id UUID;
BEGIN
    SELECT id INTO existing_user_id FROM auth.users WHERE email = 'admin@college.edu.in';

    IF existing_user_id IS NOT NULL THEN
        -- Update existing user password to 'admin123'
        UPDATE auth.users 
        SET encrypted_password = crypt('admin123', gen_salt('bf')),
            email_confirmed_at = now(),
            raw_user_meta_data = jsonb_build_object('full_name', 'Transit Administrator', 'role', 'admin')
        WHERE id = existing_user_id;

        -- Ensure profile has role admin
        INSERT INTO public.profiles (id, email, full_name, role)
        VALUES (existing_user_id, 'admin@college.edu.in', 'Transit Administrator', 'admin')
        ON CONFLICT (id) DO UPDATE SET role = 'admin';
    ELSE
        -- Insert new auth user with password 'admin123'
        INSERT INTO auth.users (
            id,
            instance_id,
            email,
            encrypted_password,
            email_confirmed_at,
            raw_app_meta_data,
            raw_user_meta_data,
            created_at,
            updated_at,
            role,
            aud
        ) VALUES (
            new_user_id,
            '00000000-0000-0000-0000-000000000000',
            'admin@college.edu.in',
            crypt('admin123', gen_salt('bf')),
            now(),
            '{"provider":"email","providers":["email"]}',
            jsonb_build_object('full_name', 'Transit Administrator', 'role', 'admin'),
            now(),
            now(),
            'authenticated',
            'authenticated'
        );

        -- Ensure profile has role admin
        INSERT INTO public.profiles (id, email, full_name, role)
        VALUES (new_user_id, 'admin@college.edu.in', 'Transit Administrator', 'admin')
        ON CONFLICT (id) DO UPDATE SET role = 'admin';
    END IF;
END $$;

