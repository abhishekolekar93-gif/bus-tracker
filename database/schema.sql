-- =====================================================================
-- COLLEGE BUS LIVE LOCATION TRACKING SYSTEM
-- DATABASE SCHEMA (PostgreSQL / Supabase)
-- =====================================================================

-- 1. ENUMS
-- Custom data types for roles, bus operational statuses, and trip states.
DO $$ BEGIN
    CREATE TYPE user_role AS ENUM ('admin', 'driver', 'student');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE bus_status AS ENUM ('active', 'inactive', 'maintenance');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE trip_status AS ENUM ('scheduled', 'in_progress', 'completed', 'cancelled');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- 2. PROFILES TABLE
-- Extends Supabase auth.users with custom profile data and system roles.
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    full_name TEXT NOT NULL,
    phone_number TEXT,
    role user_role NOT NULL DEFAULT 'student',
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 3. AUTOMATIC PROFILE CREATION TRIGGER
-- Whenever a user signs up via Supabase Auth, a profile row is automatically created.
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

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 4. BUSES TABLE
-- Stores college bus fleet information.
CREATE TABLE IF NOT EXISTS public.buses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bus_number TEXT UNIQUE NOT NULL,      -- e.g. "BUS-01", "College Bus 10"
    plate_number TEXT UNIQUE NOT NULL,    -- e.g. "KA-01-AB-1234"
    capacity INTEGER NOT NULL DEFAULT 40,
    status bus_status NOT NULL DEFAULT 'inactive',
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 5. DRIVERS TABLE
-- Stores driver details, referencing a profile that holds the 'driver' role.
CREATE TABLE IF NOT EXISTS public.drivers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    profile_id UUID UNIQUE NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    driver_code TEXT UNIQUE,
    license_number TEXT NOT NULL,
    is_available BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 6. ROUTES TABLE
-- Defined bus travel routes across town / campus.
CREATE TABLE IF NOT EXISTS public.routes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    route_name TEXT NOT NULL,             -- e.g. "Route 1: City Center to Campus"
    start_point TEXT NOT NULL,            -- e.g. "City Railway Station"
    end_point TEXT NOT NULL,              -- e.g. "Engineering College Campus"
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 7. BUS STOPS TABLE
-- Ordered pickup/drop-off stops along a specific route.
CREATE TABLE IF NOT EXISTS public.bus_stops (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    route_id UUID NOT NULL REFERENCES public.routes(id) ON DELETE CASCADE,
    stop_name TEXT NOT NULL,
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    stop_order INTEGER NOT NULL,          -- Sequence: 1, 2, 3...
    estimated_arrival_minutes INTEGER NOT NULL DEFAULT 0, -- Minutes from route start
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    UNIQUE(route_id, stop_order)
);

-- 8. BUS ASSIGNMENTS TABLE
-- Maps a driver and route to a bus. Managed by Administrators.
CREATE TABLE IF NOT EXISTS public.bus_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bus_id UUID NOT NULL REFERENCES public.buses(id) ON DELETE CASCADE,
    driver_id UUID NOT NULL REFERENCES public.drivers(id) ON DELETE CASCADE,
    route_id UUID NOT NULL REFERENCES public.routes(id) ON DELETE CASCADE,
    is_active BOOLEAN NOT NULL DEFAULT true,
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 9. TRIPS TABLE
-- Created when a driver starts a trip and closed when the driver ends the trip.
CREATE TABLE IF NOT EXISTS public.trips (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bus_id UUID NOT NULL REFERENCES public.buses(id) ON DELETE CASCADE,
    driver_id UUID NOT NULL REFERENCES public.drivers(id) ON DELETE CASCADE,
    route_id UUID NOT NULL REFERENCES public.routes(id) ON DELETE CASCADE,
    status trip_status NOT NULL DEFAULT 'scheduled',
    current_stop_order INTEGER NOT NULL DEFAULT 0,
    last_stop_id UUID REFERENCES public.bus_stops(id) ON DELETE SET NULL,
    start_time TIMESTAMPTZ,
    end_time TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_trips_one_active_per_bus
    ON public.trips (bus_id) WHERE status = 'in_progress';
CREATE UNIQUE INDEX IF NOT EXISTS idx_trips_one_active_per_driver
    ON public.trips (driver_id) WHERE status = 'in_progress';

-- 10. BUS LIVE LOCATIONS TABLE
-- Fast-lookup table holding exactly 1 current location row per bus.
-- Students query and subscribe to this table for smooth live tracking on Google Maps.
CREATE TABLE IF NOT EXISTS public.bus_locations (
    bus_id UUID PRIMARY KEY REFERENCES public.buses(id) ON DELETE CASCADE,
    trip_id UUID REFERENCES public.trips(id) ON DELETE SET NULL,
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    speed DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    heading DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 11. LOCATION HISTORY TABLE
-- Historical breadcrumbs for audit, trip route review, and analytics.
CREATE TABLE IF NOT EXISTS public.location_history (
    id BIGSERIAL PRIMARY KEY,
    trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
    bus_id UUID NOT NULL REFERENCES public.buses(id) ON DELETE CASCADE,
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    speed DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    heading DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- =====================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- =====================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.buses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.drivers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bus_stops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bus_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bus_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.location_history ENABLE ROW LEVEL SECURITY;

-- Helper function to inspect the caller's role (bypasses RLS recursion safely)
CREATE OR REPLACE FUNCTION public.get_auth_role()
RETURNS user_role
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $$
    SELECT role FROM public.profiles WHERE id = auth.uid();
$$;

-- Profiles: Anyone authenticated can view; users can insert/update their own profile.
-- Admin operations are handled safely via service_role to prevent circular RLS recursion.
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

-- Buses: Viewable by all authenticated users; modified only by Admins.
DROP POLICY IF EXISTS "Everyone authenticated can view buses" ON public.buses;
CREATE POLICY "Everyone authenticated can view buses"
ON public.buses FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Admins have full access to buses" ON public.buses;
CREATE POLICY "Admins have full access to buses"
ON public.buses FOR ALL TO authenticated USING (public.get_auth_role() = 'admin');

-- Routes: Viewable by all authenticated users; modified only by Admins.
DROP POLICY IF EXISTS "Everyone authenticated can view routes" ON public.routes;
CREATE POLICY "Everyone authenticated can view routes"
ON public.routes FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Admins have full access to routes" ON public.routes;
CREATE POLICY "Admins have full access to routes"
ON public.routes FOR ALL TO authenticated USING (public.get_auth_role() = 'admin');

-- Bus Stops: Viewable by all authenticated users; modified only by Admins.
DROP POLICY IF EXISTS "Everyone authenticated can view bus stops" ON public.bus_stops;
CREATE POLICY "Everyone authenticated can view bus stops"
ON public.bus_stops FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Admins have full access to bus stops" ON public.bus_stops;
CREATE POLICY "Admins have full access to bus stops"
ON public.bus_stops FOR ALL TO authenticated USING (public.get_auth_role() = 'admin');

-- Drivers: Viewable by all authenticated users; modified only by Admins.
DROP POLICY IF EXISTS "Everyone authenticated can view drivers info" ON public.drivers;
CREATE POLICY "Everyone authenticated can view drivers info"
ON public.drivers FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Admins have full access to drivers" ON public.drivers;
CREATE POLICY "Admins have full access to drivers"
ON public.drivers FOR ALL TO authenticated USING (public.get_auth_role() = 'admin');

-- Bus Assignments: Viewable by all authenticated users; modified only by Admins.
DROP POLICY IF EXISTS "Authenticated users can view assignments" ON public.bus_assignments;
CREATE POLICY "Authenticated users can view assignments"
ON public.bus_assignments FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Admins have full access to assignments" ON public.bus_assignments;
CREATE POLICY "Admins have full access to assignments"
ON public.bus_assignments FOR ALL TO authenticated USING (public.get_auth_role() = 'admin');

-- Trips: Viewable by all authenticated users; Drivers can start/update their own; Admins full control.
DROP POLICY IF EXISTS "Authenticated users can view trips" ON public.trips;
CREATE POLICY "Authenticated users can view trips"
ON public.trips FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Drivers and Admins can manage trips" ON public.trips;
CREATE POLICY "Drivers and Admins can manage trips"
ON public.trips FOR ALL TO authenticated
USING (
    public.get_auth_role() = 'admin' OR 
    driver_id IN (SELECT id FROM public.drivers WHERE profile_id = auth.uid())
);

-- Bus Locations: Viewable by all authenticated users; Updated only by Drivers and Admins.
DROP POLICY IF EXISTS "Authenticated users can view live bus locations" ON public.bus_locations;
CREATE POLICY "Authenticated users can view live bus locations"
ON public.bus_locations FOR SELECT TO authenticated USING (true);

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

-- Location History: Viewable by all; Insertable by Drivers & Admins.
DROP POLICY IF EXISTS "Authenticated users can view location history" ON public.location_history;
CREATE POLICY "Authenticated users can view location history"
ON public.location_history FOR SELECT TO authenticated USING (true);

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

-- =====================================================================
-- REALTIME SUBSCRIPTIONS
-- Adds live tables to the Supabase Realtime publication channel.
-- =====================================================================
DO $$ BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.bus_locations;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.trips;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

