'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import api from '../lib/api';
import { AdminShell } from '../components/AdminShell';
import {
  Bus,
  Radio,
  Route as RouteIcon,
  Users,
  Clock,
  RefreshCw,
  Plus,
  AlertTriangle,
  CheckCircle2,
  Activity,
  ArrowUpRight,
  PauseCircle,
} from 'lucide-react';

function formatRelativeTime(iso) {
  if (!iso) return 'No timestamp';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 15) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
}

export default function DashboardPage() {
  const [buses, setBuses] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [activeTrips, setActiveTrips] = useState([]);
  const [liveLocations, setLiveLocations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastRefreshed, setLastRefreshed] = useState(null);

  const loadDashboardData = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const [busesRes, tripsRes, routesRes, locRes] = await Promise.all([
        api.get('/buses'),
        api.get('/trips/active'),
        api.get('/routes'),
        api.get('/location/all/live'),
      ]);

      setBuses(busesRes.data?.data || []);
      setActiveTrips(tripsRes.data?.data || []);
      setRoutes(routesRes.data?.data || []);
      setLiveLocations(locRes.data?.data || []);
      setLastRefreshed(new Date());
    } catch (err) {
      setError(
        err.response?.data?.message ||
          err.message ||
          'Failed to load fleet overview from backend.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  const totalBuses = buses.length;
  const activeBusesCount = buses.filter((b) => b.status === 'active').length;
  const maintenanceBusesCount = buses.filter((b) => b.status === 'maintenance').length;
  const inactiveBusesCount = buses.filter((b) => b.status !== 'active').length;
  const ongoingTripsCount = activeTrips.length;
  const assignedBusesCount = buses.filter((b) => b.route_id && b.assigned_driver).length;

  const kpiCards = [
    {
      label: 'Total Buses',
      value: totalBuses,
      sub: `${assignedBusesCount} assigned to routes`,
      icon: Bus,
      color: '#3B82F6',
      bg: 'rgba(59, 130, 246, 0.14)',
      href: '/buses',
    },
    {
      label: 'Active Buses',
      value: activeBusesCount,
      sub: `${liveLocations.length} GPS feeds recorded`,
      icon: CheckCircle2,
      color: '#22C55E',
      bg: 'rgba(34, 197, 94, 0.14)',
      href: '/live-fleet',
    },
    {
      label: 'Inactive Buses',
      value: inactiveBusesCount,
      sub: `${maintenanceBusesCount} in maintenance`,
      icon: PauseCircle,
      color: '#F59E0B',
      bg: 'rgba(245, 158, 11, 0.14)',
      href: '/buses',
    },
    {
      label: 'Ongoing Trips',
      value: ongoingTripsCount,
      sub: `${routes.length} configured routes`,
      icon: Radio,
      color: '#22C55E',
      bg: 'rgba(34, 197, 94, 0.14)',
      href: '/live-fleet',
    },
  ];

  // Build real operational alerts from backend state
  const alerts = [];
  liveLocations.forEach((loc) => {
    const ageSec = (Date.now() - new Date(loc.updated_at).getTime()) / 1000;
    if (ageSec > 60) {
      alerts.push({
        id: `stale-${loc.bus_id}`,
        level: 'warning',
        title: `${loc.bus?.bus_number || 'Bus'} GPS signal stale`,
        detail: `Last ping ${formatRelativeTime(loc.updated_at)}`,
      });
    }
  });
  buses
    .filter((b) => !b.route_id || !b.assigned_driver)
    .slice(0, 3)
    .forEach((b) => {
      alerts.push({
        id: `unassigned-${b.id}`,
        level: 'info',
        title: `${b.bus_number} missing assignment`,
        detail: !b.route_id ? 'No route assigned' : 'No driver assigned',
      });
    });

  const activePct = totalBuses ? Math.round((activeBusesCount / totalBuses) * 100) : 0;
  const standbyPct = totalBuses
    ? Math.round(((totalBuses - activeBusesCount - maintenanceBusesCount) / totalBuses) * 100)
    : 0;
  const maintPct = totalBuses ? Math.max(0, 100 - activePct - standbyPct) : 0;

  return (
    <AdminShell>
      <div className="page-body">
        {/* Header Bar */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '1rem',
            marginBottom: '1.5rem',
          }}
        >
          <div>
            <h1>Fleet Operations Overview</h1>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
              Real-time fleet metrics, ongoing trips, and dispatch status
              {lastRefreshed ? ` • Synced ${lastRefreshed.toLocaleTimeString()}` : ''}
            </p>
          </div>

          <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={loadDashboardData}
              disabled={loading}
              className="btn btn-secondary btn-sm"
            >
              <RefreshCw size={14} />
              <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
            </button>
            <Link href="/live-fleet" className="btn btn-primary btn-sm">
              <Radio size={14} />
              <span>Open Live Map</span>
            </Link>
          </div>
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
              gap: '1rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', color: '#FCA5A5', fontSize: '0.85rem' }}>
              <AlertTriangle size={16} color="#EF4444" />
              <span>{error}</span>
            </div>
            <button type="button" onClick={loadDashboardData} className="btn btn-secondary btn-sm">
              Retry
            </button>
          </div>
        )}

        {/* KPI Cards */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '1rem',
            marginBottom: '1.5rem',
          }}
        >
          {loading
            ? [1, 2, 3, 4].map((i) => (
                <div key={i} className="stat-card" style={{ height: '104px' }}>
                  <div style={{ flex: 1 }}>
                    <div className="skeleton" style={{ width: '90px', height: '12px', marginBottom: '10px' }} />
                    <div className="skeleton" style={{ width: '48px', height: '28px' }} />
                  </div>
                  <div className="skeleton" style={{ width: '42px', height: '42px', borderRadius: '10px' }} />
                </div>
              ))
            : kpiCards.map((card) => {
                const Icon = card.icon;
                return (
                  <Link
                    key={card.label}
                    href={card.href}
                    className="stat-card"
                    style={{ textDecoration: 'none' }}
                  >
                    <div>
                      <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                        {card.label}
                      </div>
                      <div style={{ fontSize: '1.85rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: '0.2rem', lineHeight: 1.15 }}>
                        {card.value}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.3rem' }}>
                        {card.sub}
                      </div>
                    </div>
                    <div
                      style={{
                        width: '44px',
                        height: '44px',
                        borderRadius: '10px',
                        backgroundColor: card.bg,
                        color: card.color,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <Icon size={20} />
                    </div>
                  </Link>
                );
              })}
        </div>

        {/* Middle Grid: Fleet Activity Chart + Quick Actions & Notifications */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
            gap: '1.25rem',
            marginBottom: '1.5rem',
          }}
        >
          {/* Fleet Status & Activity Breakdown */}
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Activity size={17} color="#3B82F6" />
                <h3>Fleet Activity Breakdown</h3>
              </div>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                {totalBuses} total vehicles
              </span>
            </div>

            {totalBuses === 0 && !loading ? (
              <div style={{ padding: '2rem 0', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                No fleet vehicles registered yet.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {/* Segmented Bar */}
                <div
                  style={{
                    height: '12px',
                    borderRadius: '9999px',
                    backgroundColor: 'var(--bg-main)',
                    overflow: 'hidden',
                    display: 'flex',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  <div style={{ width: `${activePct}%`, backgroundColor: '#22C55E', transition: 'width 0.3s ease' }} />
                  <div style={{ width: `${standbyPct}%`, backgroundColor: '#3B82F6', transition: 'width 0.3s ease' }} />
                  <div style={{ width: `${maintPct}%`, backgroundColor: '#F59E0B', transition: 'width 0.3s ease' }} />
                </div>

                {/* Metric Bars */}
                {[
                  { label: 'Active On Route', count: activeBusesCount, pct: activePct, color: '#22C55E' },
                  {
                    label: 'Standby / Ready',
                    count: Math.max(0, totalBuses - activeBusesCount - maintenanceBusesCount),
                    pct: standbyPct,
                    color: '#3B82F6',
                  },
                  { label: 'Maintenance', count: maintenanceBusesCount, pct: maintPct, color: '#F59E0B' },
                ].map((row) => (
                  <div key={row.label} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <span style={{ width: '9px', height: '9px', borderRadius: '50%', backgroundColor: row.color }} />
                      <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{row.label}</span>
                    </div>
                    <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
                      {row.count} ({row.pct}%)
                    </span>
                  </div>
                ))}

                <div
                  style={{
                    marginTop: '0.35rem',
                    paddingTop: '0.85rem',
                    borderTop: '1px solid var(--border-color)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: '0.78rem',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <span>Routes Configured: <strong style={{ color: 'var(--text-primary)' }}>{routes.length}</strong></span>
                  <span>Live GPS Feeds: <strong style={{ color: '#22C55E' }}>{liveLocations.length}</strong></span>
                </div>
              </div>
            )}
          </div>

          {/* Quick Actions & Latest Alerts */}
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3>Quick Actions</h3>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
              <Link href="/live-fleet" className="btn btn-secondary btn-sm" style={{ justifyContent: 'flex-start' }}>
                <Radio size={14} color="#22C55E" />
                <span>Live Fleet Map</span>
              </Link>
              <Link href="/buses" className="btn btn-secondary btn-sm" style={{ justifyContent: 'flex-start' }}>
                <Plus size={14} color="#3B82F6" />
                <span>Manage Buses</span>
              </Link>
              <Link href="/routes" className="btn btn-secondary btn-sm" style={{ justifyContent: 'flex-start' }}>
                <RouteIcon size={14} color="#3B82F6" />
                <span>Manage Routes</span>
              </Link>
              <Link href="/drivers" className="btn btn-secondary btn-sm" style={{ justifyContent: 'flex-start' }}>
                <Users size={14} color="#F59E0B" />
                <span>Manage Drivers</span>
              </Link>
            </div>

            <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '0.9rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.65rem' }}>
                <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                  Operational Alerts ({alerts.length})
                </span>
                <Link href="/notifications" style={{ fontSize: '0.75rem', color: 'var(--primary)', textDecoration: 'none' }}>
                  View all
                </Link>
              </div>

              {alerts.length === 0 ? (
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  All active fleet systems operating normally.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                  {alerts.slice(0, 3).map((alert) => (
                    <div
                      key={alert.id}
                      style={{
                        padding: '0.55rem 0.75rem',
                        borderRadius: '8px',
                        backgroundColor: 'var(--bg-main)',
                        border: '1px solid var(--border-color)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '0.5rem',
                      }}
                    >
                      <span style={{ fontSize: '0.78rem', color: 'var(--text-primary)', fontWeight: 500 }}>
                        {alert.title}
                      </span>
                      <span style={{ fontSize: '0.72rem', color: alert.level === 'warning' ? '#F59E0B' : 'var(--text-secondary)' }}>
                        {alert.detail}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Bottom Grid: Ongoing Trips & Recent Bus Telemetry Updates */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
            gap: '1.25rem',
          }}
        >
          {/* Ongoing Trips */}
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3>Ongoing Trips ({activeTrips.length})</h3>
              <Link href="/live-fleet" style={{ fontSize: '0.78rem', color: 'var(--primary)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                <span>Track on map</span>
                <ArrowUpRight size={13} />
              </Link>
            </div>

            {activeTrips.length === 0 ? (
              <div style={{ padding: '1.5rem 0', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.84rem' }}>
                No trips currently in progress.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                {activeTrips.map((trip) => (
                  <div
                    key={trip.id}
                    style={{
                      padding: '0.75rem 0.9rem',
                      borderRadius: '10px',
                      backgroundColor: 'var(--bg-main)',
                      border: '1px solid var(--border-color)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.75rem',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {trip.bus?.bus_number || 'Bus'} • {trip.route?.route_name || 'Route'}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                        Driver: {trip.driver?.profile?.full_name || 'Assigned Driver'}
                      </div>
                    </div>
                    <span className="badge badge-active">
                      <span className="badge-dot" />
                      In Progress
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent Bus GPS Updates */}
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3>Recent Bus Telemetry Updates</h3>
              <Clock size={16} color="var(--text-secondary)" />
            </div>

            {liveLocations.length === 0 ? (
              <div style={{ padding: '1.5rem 0', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.84rem' }}>
                No live GPS pings recorded yet.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                {liveLocations.slice(0, 5).map((loc) => {
                  const ageSec = (Date.now() - new Date(loc.updated_at).getTime()) / 1000;
                  const stale = ageSec > 60;
                  return (
                    <div
                      key={loc.bus_id}
                      style={{
                        padding: '0.75rem 0.9rem',
                        borderRadius: '10px',
                        backgroundColor: 'var(--bg-main)',
                        border: '1px solid var(--border-color)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '0.75rem',
                      }}
                    >
                      <div>
                        <div style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                          {loc.bus?.bus_number || 'Bus'}
                        </div>
                        <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                          {Number(loc.latitude).toFixed(4)}, {Number(loc.longitude).toFixed(4)} • {Math.round(loc.speed || 0)} km/h
                        </div>
                      </div>
                      <span className={`badge ${stale ? 'badge-maintenance' : 'badge-active'}`}>
                        <span className="badge-dot" />
                        {formatRelativeTime(loc.updated_at)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
