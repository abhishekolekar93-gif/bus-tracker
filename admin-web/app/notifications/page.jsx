'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import api from '../../lib/api';
import { supabase } from '../../lib/supabase';
import { AdminShell } from '../../components/AdminShell';
import {
  Bell,
  AlertTriangle,
  Radio,
  Bus,
  Route as RouteIcon,
  RefreshCw,
  ArrowUpRight,
  CheckCircle2,
} from 'lucide-react';

function formatRelativeTime(iso) {
  if (!iso) return 'Just now';
  const sec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (sec < 10) return 'Just now';
  if (sec < 60) return `${sec}s ago`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
}

export default function NotificationsPage() {
  const [buses, setBuses] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [activeTrips, setActiveTrips] = useState([]);
  const [liveLocations, setLiveLocations] = useState([]);
  const [filter, setFilter] = useState('all'); // 'all' | 'gps' | 'fleet' | 'system'
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadAlerts = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const [busRes, routeRes, tripRes, locRes] = await Promise.all([
        api.get('/buses'),
        api.get('/routes'),
        api.get('/trips/active'),
        api.get('/location/all/live'),
      ]);

      setBuses(busRes.data?.data || []);
      setRoutes(routeRes.data?.data || []);
      setActiveTrips(tripRes.data?.data || []);
      setLiveLocations(locRes.data?.data || []);
    } catch (err) {
      setError(
        err.response?.data?.message ||
          err.message ||
          'Failed to load operational alerts.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAlerts();

    const channel = supabase
      .channel('admin-notifications-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bus_locations' },
        () => {
          loadAlerts();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadAlerts]);

  // Build real operational notifications from backend state
  const notifications = [];

  liveLocations.forEach((loc) => {
    const ageSec = (Date.now() - new Date(loc.updated_at).getTime()) / 1000;
    if (ageSec > 60) {
      notifications.push({
        id: `stale-${loc.bus_id}`,
        category: 'gps',
        severity: 'warning',
        title: `Stale GPS Signal — ${loc.bus?.bus_number || 'Bus'}`,
        description: `No GPS update received for ${formatRelativeTime(loc.updated_at)}. Driver may be outside the 60 km geofence or offline.`,
        time: formatRelativeTime(loc.updated_at),
        href: '/live-fleet',
      });
    }
  });

  activeTrips.forEach((trip) => {
    const hasLoc = liveLocations.some((l) => l.bus_id === trip.bus?.id);
    notifications.push({
      id: `trip-${trip.id}`,
      category: hasLoc ? 'fleet' : 'gps',
      severity: hasLoc ? 'success' : 'warning',
      title: `Active Trip — ${trip.bus?.bus_number || 'Bus'} on ${trip.route?.route_name || 'Route'}`,
      description: hasLoc
        ? `Driver ${trip.driver?.profile?.full_name || 'Assigned'} is broadcasting live GPS.`
        : `Trip is in progress, waiting for first live GPS coordinate.`,
      time: formatRelativeTime(trip.start_time),
      href: '/live-fleet',
    });
  });

  buses
    .filter((b) => b.status === 'maintenance')
    .forEach((b) => {
      notifications.push({
        id: `maint-${b.id}`,
        category: 'fleet',
        severity: 'warning',
        title: `Vehicle in Maintenance — ${b.bus_number}`,
        description: `${b.plate_number} is currently marked under maintenance.`,
        time: 'Current status',
        href: '/buses',
      });
    });

  buses
    .filter((b) => !b.route_id || !b.assigned_driver)
    .forEach((b) => {
      notifications.push({
        id: `assign-${b.id}`,
        category: 'system',
        severity: 'info',
        title: `Unassigned Vehicle — ${b.bus_number}`,
        description: !b.route_id
          ? 'No transit route assigned to this vehicle.'
          : 'No driver assigned to this vehicle.',
        time: 'Configuration',
        href: '/buses',
      });
    });

  routes
    .filter((r) => !r.bus_stops || r.bus_stops.length === 0)
    .forEach((r) => {
      notifications.push({
        id: `route-empty-${r.id}`,
        category: 'system',
        severity: 'info',
        title: `Route Missing Stops — ${r.route_name}`,
        description: `${r.start_point} → ${r.end_point} has 0 bus stops configured.`,
        time: 'Configuration',
        href: '/routes',
      });
    });

  const filtered = notifications.filter((n) =>
    filter === 'all' ? true : n.category === filter
  );

  return (
    <AdminShell>
      <div className="page-body">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '1.5rem',
            flexWrap: 'wrap',
            gap: '1rem',
          }}
        >
          <div>
            <h1>Notifications &amp; Operational Alerts</h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginTop: '0.2rem' }}>
              Live GPS connection alerts, ongoing trip updates, and fleet configuration notices.
            </p>
          </div>
          <button type="button" onClick={loadAlerts} disabled={loading} className="btn btn-secondary btn-sm">
            <RefreshCw size={14} />
            <span>{loading ? 'Checking...' : 'Refresh Alerts'}</span>
          </button>
        </div>

        {error && (
          <div
            className="card"
            style={{
              marginBottom: '1.25rem',
              borderColor: 'rgba(239, 68, 68, 0.45)',
              backgroundColor: 'var(--danger-light)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span style={{ color: '#FCA5A5', fontSize: '0.85rem' }}>{error}</span>
            <button type="button" onClick={loadAlerts} className="btn btn-secondary btn-sm">
              Retry
            </button>
          </div>
        )}

        {/* Filter Pills */}
        <div style={{ display: 'flex', gap: '0.45rem', marginBottom: '1.25rem', flexWrap: 'wrap' }}>
          {[
            { key: 'all', label: `All (${notifications.length})` },
            { key: 'gps', label: 'GPS Alerts' },
            { key: 'fleet', label: 'Bus & Trip Updates' },
            { key: 'system', label: 'System & Routes' },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key)}
              className={`btn btn-sm ${filter === tab.key ? 'btn-primary' : 'btn-secondary'}`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Alerts List */}
        {loading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {[1, 2, 3].map((i) => (
              <div key={i} className="skeleton" style={{ height: '76px', borderRadius: '12px' }} />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="card" style={{ textAlign: 'center', padding: '3rem' }}>
            <CheckCircle2 size={28} color="#22C55E" style={{ marginBottom: '0.65rem' }} />
            <h3>No Alerts in This Category</h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.84rem', marginTop: '0.25rem' }}>
              All monitored buses, routes, and GPS connections look good.
            </p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {filtered.map((item) => {
              const Icon =
                item.category === 'gps'
                  ? AlertTriangle
                  : item.category === 'fleet'
                    ? Bus
                    : item.href === '/routes'
                      ? RouteIcon
                      : Bell;
              const accent =
                item.severity === 'success'
                  ? '#22C55E'
                  : item.severity === 'warning'
                    ? '#F59E0B'
                    : '#3B82F6';

              return (
                <div
                  key={item.id}
                  className="card"
                  style={{
                    padding: '1rem 1.2rem',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '1rem',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.85rem', flex: 1 }}>
                    <div
                      style={{
                        width: '36px',
                        height: '36px',
                        borderRadius: '10px',
                        backgroundColor: `${accent}22`,
                        color: accent,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <Icon size={17} />
                    </div>
                    <div>
                      <div style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {item.title}
                      </div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                        {item.description}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                    <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                      {item.time}
                    </span>
                    <Link href={item.href} className="btn btn-secondary btn-sm">
                      <span>Open</span>
                      <ArrowUpRight size={13} />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AdminShell>
  );
}
