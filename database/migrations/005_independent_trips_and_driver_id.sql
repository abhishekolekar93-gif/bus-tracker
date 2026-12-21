-- =====================================================================
-- MIGRATION 005: INDEPENDENT MULTI-BUS TRIPS & UNIQUE DRIVER ID
-- Run this script in Supabase Dashboard -> SQL Editor -> Run
-- =====================================================================

-- 1. Add Unique Driver ID (driver_code) to public.drivers
ALTER TABLE public.drivers
  ADD COLUMN IF NOT EXISTS driver_code TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_drivers_driver_code_unique
  ON public.drivers (driver_code)
  WHERE driver_code IS NOT NULL;

-- 2. Enforce at most ONE active ('in_progress') trip per bus,
--    while allowing multiple different buses to run trips simultaneously.
CREATE UNIQUE INDEX IF NOT EXISTS idx_trips_one_active_per_bus
  ON public.trips (bus_id)
  WHERE status = 'in_progress';

-- 3. Enforce at most ONE active ('in_progress') trip per driver at a time.
CREATE UNIQUE INDEX IF NOT EXISTS idx_trips_one_active_per_driver
  ON public.trips (driver_id)
  WHERE status = 'in_progress';

-- 4. Enforce at most ONE active assignment per bus.
CREATE UNIQUE INDEX IF NOT EXISTS idx_bus_assignments_one_active_per_bus
  ON public.bus_assignments (bus_id)
  WHERE is_active = true;
