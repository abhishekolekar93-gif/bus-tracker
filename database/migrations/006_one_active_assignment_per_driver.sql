-- =====================================================================
-- MIGRATION 006: ONE ACTIVE ASSIGNMENT PER DRIVER
-- Run this script in Supabase Dashboard -> SQL Editor -> Run
-- =====================================================================

-- 1. Keep only the newest active assignment per driver and deactivate older ones
UPDATE public.bus_assignments ba
SET is_active = false
WHERE ba.is_active = true
  AND ba.id NOT IN (
    SELECT DISTINCT ON (driver_id) id
    FROM public.bus_assignments
    WHERE is_active = true
    ORDER BY driver_id, assigned_at DESC, id DESC
  );

-- 2. Enforce at most ONE active assignment per driver
CREATE UNIQUE INDEX IF NOT EXISTS idx_bus_assignments_one_active_per_driver
  ON public.bus_assignments (driver_id)
  WHERE is_active = true;
