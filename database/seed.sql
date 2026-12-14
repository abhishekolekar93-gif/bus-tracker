-- =====================================================================
-- SAMPLE SEED DATA
-- Run this AFTER creating users in Supabase to test routes, buses, and stops.
-- =====================================================================

-- 1. Insert Sample Buses
INSERT INTO public.buses (bus_number, plate_number, capacity, status)
VALUES
    ('BUS-101', 'KA-01-EQ-1001', 45, 'active'),
    ('BUS-102', 'KA-01-EQ-1002', 50, 'active'),
    ('BUS-103', 'KA-01-EQ-1003', 40, 'inactive')
ON CONFLICT (bus_number) DO NOTHING;

-- 2. Insert Sample Route
INSERT INTO public.routes (id, route_name, start_point, end_point, description)
VALUES (
    'a0000000-0000-0000-0000-000000000001',
    'Route 1 - City Center to Engineering Campus',
    'City Central Station',
    'Main College Gate',
    'Main morning and evening transit route via MG Road and North Circle'
)
ON CONFLICT (id) DO NOTHING;

-- 3. Insert Ordered Bus Stops for Route 1
INSERT INTO public.bus_stops (route_id, stop_name, latitude, longitude, stop_order, estimated_arrival_minutes)
VALUES
    ('a0000000-0000-0000-0000-000000000001', 'City Central Station', 12.9716, 77.5946, 1, 0),
    ('a0000000-0000-0000-0000-000000000001', 'Metro Junction Stop', 12.9810, 77.6030, 2, 10),
    ('a0000000-0000-0000-0000-000000000001', 'North Circle Park', 12.9920, 77.6150, 3, 22),
    ('a0000000-0000-0000-0000-000000000001', 'East Ring Cross', 13.0050, 77.6280, 4, 35),
    ('a0000000-0000-0000-0000-000000000001', 'Main College Gate', 13.0200, 77.6400, 5, 50)
ON CONFLICT (route_id, stop_order) DO NOTHING;

