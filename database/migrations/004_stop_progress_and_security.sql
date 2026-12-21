-- =====================================================================
-- MIGRATION 004: TRIP STOP PROGRESSION & SECURITY HARDENING
-- Run this script in Supabase Dashboard -> SQL Editor -> Run
-- =====================================================================

-- 1. Track monotonic stop progression on active trips
ALTER TABLE public.trips
  ADD COLUMN IF NOT EXISTS current_stop_order INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.trips
  ADD COLUMN IF NOT EXISTS last_stop_id UUID REFERENCES public.bus_stops(id) ON DELETE SET NULL;

-- 2. Prevent privilege escalation on public signups: always default role to 'student'.
--    Admin/Driver roles are assigned exclusively server-side via service_role.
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
        'student'::public.user_role
    )
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
EXCEPTION
    WHEN OTHERS THEN
        RETURN NEW;
END;
$$;

-- 3. Restrict bus_locations and location_history writes to the driver's own active trip bus
DROP POLICY IF EXISTS "Drivers and Admins can update bus locations" ON public.bus_locations;
CREATE POLICY "Drivers and Admins can update bus locations"
ON public.bus_locations FOR ALL TO authenticated
USING (
    public.get_auth_role() = 'admin' OR
    bus_id IN (
        SELECT t.bus_id
        FROM public.trips t
        JOIN public.drivers d ON d.id = t.driver_id
        WHERE d.profile_id = auth.uid() AND t.status = 'in_progress'
    )
)
WITH CHECK (
    public.get_auth_role() = 'admin' OR
    bus_id IN (
        SELECT t.bus_id
        FROM public.trips t
        JOIN public.drivers d ON d.id = t.driver_id
        WHERE d.profile_id = auth.uid() AND t.status = 'in_progress'
    )
);

DROP POLICY IF EXISTS "Drivers and Admins can insert location history" ON public.location_history;
CREATE POLICY "Drivers and Admins can insert location history"
ON public.location_history FOR INSERT TO authenticated
WITH CHECK (
    public.get_auth_role() = 'admin' OR
    bus_id IN (
        SELECT t.bus_id
        FROM public.trips t
        JOIN public.drivers d ON d.id = t.driver_id
        WHERE d.profile_id = auth.uid() AND t.status = 'in_progress'
    )
);
