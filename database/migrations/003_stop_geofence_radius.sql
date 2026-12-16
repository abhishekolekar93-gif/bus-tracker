-- =====================================================================
-- MIGRATION 003: INDIVIDUAL BUS STOP GEOFENCE RADIUS (METERS)
-- Run this script in Supabase Dashboard -> SQL Editor -> Run
-- =====================================================================

ALTER TABLE public.bus_stops
  ADD COLUMN IF NOT EXISTS geofence_radius_meters INTEGER NOT NULL DEFAULT 150;

DO $$ BEGIN
  ALTER TABLE public.bus_stops
    ADD CONSTRAINT bus_stops_geofence_radius_check
    CHECK (geofence_radius_meters >= 20 AND geofence_radius_meters <= 5000);
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
