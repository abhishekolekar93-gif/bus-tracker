'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import { supabase } from '../../lib/supabase';
import api from '../../lib/api';
import { AdminShell } from '../../components/AdminShell';
import {
  Radio,
  Bus,
  Gauge,
  Compass,
  Layers,
  Crosshair,
  Search,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
  AlertTriangle,
  Clock,
  MapPin,
  User,
  Route as RouteIcon,
  RefreshCw,
} from 'lucide-react';

const CampusMap = dynamic(() => import('../../components/CampusMap'), { ssr: false });

const STALE_THRESHOLD_SECONDS = 60;

function getAgeSeconds(iso) {
  if (!iso) return Infinity;
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
}

function formatLastUpdate(iso) {
  if (!iso) return 'No GPS ping';
  const sec = getAgeSeconds(iso);
  if (sec < 10) return 'Just now';
  if (sec < 60) return `${sec}s ago`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins}m ago`;
  return new Date(iso).toLocaleTimeString();
}

export default function LiveFleetPage() {
  const [liveLocations, setLiveLocations] = useState([]);
  const [buses, setBuses] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [activeTrips, setActiveTrips] = useState([]);

  const [selectedBusId, setSelectedBusId] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'live' | 'inactive'
  const [mapStyle, setMapStyle] = useState('street');
  const [focusKey, setFocusKey] = useState(0);
  const [mapCenter, setMapCenter] = useState(null);
  const [zoomCommand, setZoomCommand] = useState(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [, setTick] = useState(0);
  const hasSelectedInitialRef = useRef(false);

  const loadInitialFleet = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const [busesRes, locRes, routesRes, tripsRes] = await Promise.all([
        api.get('/buses'),
        api.get('/location/all/live'),
        api.get('/routes'),
        api.get('/trips/active'),
      ]);

      const busList = busesRes.data?.data || [];
      const locList = locRes.data?.data || [];
      const routeList = routesRes.data?.data || [];
      const tripList = tripsRes.data?.data || [];

      setBuses(busList);
      setLiveLocations(locList);
      setRoutes(routeList);
      setActiveTrips(tripList);

      if (!hasSelectedInitialRef.current) {
        if (locList.length > 0) {
          hasSelectedInitialRef.current = true;
          setSelectedBusId(locList[0].bus_id);
          setMapCenter([Number(locList[0].latitude), Number(locList[0].longitude)]);
          setFocusKey((k) => k + 1);
        } else if (busList.length > 0) {
          hasSelectedInitialRef.current = true;
          setSelectedBusId(busList[0].id);
          if (routeList[0]?.bus_stops?.length > 0) {
            const s = routeList[0].bus_stops[0];
            setMapCenter([Number(s.latitude), Number(s.longitude)]);
            setFocusKey((k) => k + 1);
          }
        }
      }
    } catch (err) {
      setError(
        err.response?.data?.message ||
          err.message ||
          'Failed to load live fleet telemetry.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInitialFleet();

    const channel = supabase
      .channel('admin-live-fleet-radar')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bus_locations' },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            setLiveLocations((prev) =>
              prev.filter((loc) => loc.bus_id !== payload.old?.bus_id)
            );
            return;
          }
          const updatedLoc = payload.new;
          if (!updatedLoc) return;
          setLiveLocations((prev) => {
            const idx = prev.findIndex((loc) => loc.bus_id === updatedLoc.bus_id);
            if (idx >= 0) {
              const next = [...prev];
              next[idx] = { ...next[idx], ...updatedLoc };
              return next;
            }
            return [...prev, updatedLoc];
          });
        }
      )
      .subscribe();

    const ticker = setInterval(() => setTick((t) => t + 1), 10000);
    const fallbackPoll = setInterval(async () => {
      try {
        const [locRes, tripsRes] = await Promise.all([
          api.get('/location/all/live'),
          api.get('/trips/active'),
        ]);
        if (locRes.data?.data) setLiveLocations(locRes.data.data);
        if (tripsRes.data?.data) setActiveTrips(tripsRes.data.data);
      } catch {
        // Keep existing telemetry if fallback poll fails
      }
    }, 15000);

    return () => {
      clearInterval(ticker);
      clearInterval(fallbackPoll);
      supabase.removeChannel(channel);
    };
  }, [loadInitialFleet]);

  // Merge fleet buses with liveLocations + activeTrips
  const fleetEntries = buses.map((bus) => {
    const loc = liveLocations.find((l) => l.bus_id === bus.id) || null;
    const trip = activeTrips.find((t) => t.bus?.id === bus.id) || null;
    const ageSec = loc ? getAgeSeconds(loc.updated_at) : Infinity;
    const isStale = loc ? ageSec > STALE_THRESHOLD_SECONDS : false;
    const hasGps = Boolean(loc && Number.isFinite(Number(loc.latitude)));

    return {
      bus_id: bus.id,
      bus_number: bus.bus_number,
      plate_number: bus.plate_number,
      bus_status: bus.status,
      assigned_driver: trip?.driver?.profile?.full_name || bus.assigned_driver || 'Unassigned',
      driver_phone: trip?.driver?.profile?.phone_number || bus.driver_phone || null,
      route_id: trip?.route?.id || bus.route_id || null,
      route_name: trip?.route?.route_name || bus.route_name || 'Unassigned Route',
      trip_status: trip ? 'in_progress' : 'standby',
      latitude: loc?.latitude ?? null,
      longitude: loc?.longitude ?? null,
      speed: loc?.speed ?? 0,
      heading: loc?.heading ?? 0,
      updated_at: loc?.updated_at ?? null,
      hasGps,
      isStale,
    };
  });

  const filteredFleet = fleetEntries.filter((item) => {
    const matchesSearch =
      item.bus_number.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.plate_number.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.route_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.assigned_driver.toLowerCase().includes(searchTerm.toLowerCase());

    if (!matchesSearch) return false;
    if (statusFilter === 'live') return item.hasGps && !item.isStale;
    if (statusFilter === 'inactive') return !item.hasGps || item.isStale;
    return true;
  });

  const selectedEntry =
    fleetEntries.find((e) => e.bus_id === selectedBusId) || fleetEntries[0] || null;

  const selectedRoute =
    routes.find((r) => r.id === selectedEntry?.route_id) || null;

  const mapMarkers = fleetEntries.filter((e) => e.hasGps);

  const liveFreshCount = fleetEntries.filter((e) => e.hasGps && !e.isStale).length;
  const staleCount = fleetEntries.filter((e) => e.hasGps && e.isStale).length;
  const offlineCount = fleetEntries.filter((e) => !e.hasGps).length;

  const handleSelectEntry = (entry) => {
    setSelectedBusId(entry.bus_id);
    if (entry.hasGps) {
      setMapCenter([Number(entry.latitude), Number(entry.longitude)]);
      setFocusKey((k) => k + 1);
    } else {
      const r = routes.find((rt) => rt.id === entry.route_id);
      if (r?.bus_stops?.[0]) {
        setMapCenter([Number(r.bus_stops[0].latitude), Number(r.bus_stops[0].longitude)]);
        setFocusKey((k) => k + 1);
      }
    }
  };

  const handleRecenter = () => {
    if (selectedEntry?.hasGps) {
      setMapCenter([Number(selectedEntry.latitude), Number(selectedEntry.longitude)]);
      setFocusKey((k) => k + 1);
    } else if (mapMarkers[0]) {
      setMapCenter([Number(mapMarkers[0].latitude), Number(mapMarkers[0].longitude)]);
      setFocusKey((k) => k + 1);
    }
  };

  const toggleFullscreen = () => {
    setIsFullscreen((prev) => !prev);
    setZoomCommand({ type: 'invalidate', seq: Date.now() });
  };

  return (
    <AdminShell>
      <div className="page-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {/* Fleet Status Summary Bar */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.85rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
            <span className="badge badge-active">
              <span className="badge-dot" />
              {liveFreshCount} Live GPS
            </span>
            <span className="badge badge-maintenance">
              <span className="badge-dot" />
              {staleCount} Stale
            </span>
            <span className="badge badge-inactive">
              <span className="badge-dot" />
              {offlineCount} Offline / Standby
            </span>
          </div>

          <button
            type="button"
            onClick={loadInitialFleet}
            disabled={loading}
            className="btn btn-secondary btn-sm"
          >
            <RefreshCw size={14} />
            <span>{loading ? 'Syncing...' : 'Sync Fleet'}</span>
          </button>
        </div>

        {error && (
          <div
            className="card"
            style={{
              padding: '0.85rem 1rem',
              borderColor: 'rgba(239, 68, 68, 0.45)',
              backgroundColor: 'var(--danger-light)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span style={{ color: '#FCA5A5', fontSize: '0.84rem' }}>{error}</span>
            <button type="button" onClick={loadInitialFleet} className="btn btn-secondary btn-sm">
              Retry
            </button>
          </div>
        )}

        {/* 3-Column Map-Centric Workspace */}
        <div className="live-fleet-grid">
          {/* LEFT PANEL: Searchable Bus List */}
          <div
            className="card"
            style={{
              padding: '1rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.75rem',
              maxHeight: '680px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ fontSize: '0.92rem' }}>Fleet Units ({filteredFleet.length})</h3>
              <Radio size={15} color="#22C55E" />
            </div>

            <div style={{ position: 'relative' }}>
              <Search
                size={14}
                color="var(--text-secondary)"
                style={{ position: 'absolute', left: '0.7rem', top: '50%', transform: 'translateY(-50%)' }}
              />
              <input
                type="text"
                className="form-control"
                placeholder="Search bus, route, driver..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                style={{ paddingLeft: '2.1rem', fontSize: '0.8rem', paddingTop: '0.45rem', paddingBottom: '0.45rem' }}
              />
            </div>

            <div style={{ display: 'flex', gap: '0.35rem' }}>
              {[
                { key: 'all', label: 'All' },
                { key: 'live', label: 'Live' },
                { key: 'inactive', label: 'Inactive' },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`btn btn-sm ${statusFilter === tab.key ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ flex: 1, padding: '0.35rem 0.5rem', fontSize: '0.74rem' }}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {loading && fleetEntries.length === 0 ? (
                [1, 2, 3].map((i) => (
                  <div key={i} className="skeleton" style={{ height: '68px', borderRadius: '10px' }} />
                ))
              ) : filteredFleet.length === 0 ? (
                <div style={{ padding: '2rem 0.5rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                  No buses match your filter.
                </div>
              ) : (
                filteredFleet.map((entry) => {
                  const isSelected = selectedEntry?.bus_id === entry.bus_id;
                  const dotColor = !entry.hasGps
                    ? '#64748B'
                    : entry.isStale
                      ? '#F59E0B'
                      : '#22C55E';
                  return (
                    <button
                      key={entry.bus_id}
                      type="button"
                      onClick={() => handleSelectEntry(entry)}
                      style={{
                        textAlign: 'left',
                        padding: '0.75rem 0.85rem',
                        borderRadius: '10px',
                        border: isSelected ? '1px solid #3B82F6' : '1px solid var(--border-color)',
                        backgroundColor: isSelected ? 'rgba(59, 130, 246, 0.14)' : 'var(--bg-main)',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.25rem',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                          <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: dotColor }} />
                          <span style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--text-primary)' }}>
                            {entry.bus_number}
                          </span>
                        </div>
                        <span style={{ fontSize: '0.72rem', color: dotColor, fontWeight: 600 }}>
                          {entry.hasGps ? `${Math.round(entry.speed || 0)} km/h` : 'Standby'}
                        </span>
                      </div>

                      <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {entry.route_name}
                      </div>
                      <div style={{ fontSize: '0.7rem', color: '#64748B' }}>
                        {entry.hasGps ? formatLastUpdate(entry.updated_at) : entry.plate_number}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* CENTER PANEL: Large Interactive Map */}
          <div
            className="card"
            style={
              isFullscreen
                ? {
                    position: 'fixed',
                    inset: '12px',
                    zIndex: 80,
                    padding: 0,
                    overflow: 'hidden',
                    borderRadius: '14px',
                  }
                : {
                    padding: 0,
                    overflow: 'hidden',
                    position: 'relative',
                    minHeight: '580px',
                    height: '680px',
                  }
            }
          >
            <CampusMap
              buses={mapMarkers}
              stops={selectedRoute?.bus_stops || []}
              selectedBusId={selectedEntry?.bus_id || null}
              onSelectBus={(bus) => handleSelectEntry(bus)}
              center={mapCenter}
              zoom={14}
              height="100%"
              mapStyle={mapStyle}
              focusKey={focusKey}
              zoomCommand={zoomCommand}
              hideDefaultZoom
            />

            {/* Top-Left Floating Map Title */}
            <div
              style={{
                position: 'absolute',
                top: '12px',
                left: '12px',
                zIndex: 20,
                backgroundColor: 'rgba(11, 18, 32, 0.88)',
                border: '1px solid var(--border-color)',
                borderRadius: '10px',
                padding: '0.45rem 0.75rem',
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
              }}
            >
              <Bus size={15} color="#3B82F6" />
              <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                {selectedEntry ? `${selectedEntry.bus_number} • ${selectedEntry.route_name}` : 'Live Campus Radar'}
              </span>
            </div>

            {/* Top-Right Floating Map Controls */}
            <div
              style={{
                position: 'absolute',
                top: '12px',
                right: '12px',
                zIndex: 20,
                display: 'flex',
                gap: '0.4rem',
              }}
            >
              <button
                type="button"
                onClick={() => setMapStyle((s) => (s === 'street' ? 'satellite' : 'street'))}
                className="btn btn-secondary btn-sm"
                title="Switch Map Layer"
              >
                <Layers size={14} />
                <span>{mapStyle === 'street' ? 'Satellite' : 'Street'}</span>
              </button>
              <button
                type="button"
                onClick={handleRecenter}
                className="btn btn-secondary btn-icon"
                title="Recenter Map"
              >
                <Crosshair size={15} />
              </button>
              <button
                type="button"
                onClick={() => setZoomCommand({ type: 'in', seq: Date.now() })}
                className="btn btn-secondary btn-icon"
                title="Zoom In"
              >
                <ZoomIn size={15} />
              </button>
              <button
                type="button"
                onClick={() => setZoomCommand({ type: 'out', seq: Date.now() })}
                className="btn btn-secondary btn-icon"
                title="Zoom Out"
              >
                <ZoomOut size={15} />
              </button>
              <button
                type="button"
                onClick={toggleFullscreen}
                className="btn btn-secondary btn-icon"
                title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Map'}
              >
                {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              </button>
            </div>
          </div>

          {/* RIGHT PANEL: Selected Bus Information */}
          <div
            className="card live-fleet-detail-panel"
            style={{
              padding: '1.15rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.9rem',
              maxHeight: '680px',
              overflowY: 'auto',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ fontSize: '0.95rem' }}>Selected Vehicle</h3>
              {selectedEntry && (
                <span
                  className={`badge ${
                    !selectedEntry.hasGps
                      ? 'badge-inactive'
                      : selectedEntry.isStale
                        ? 'badge-maintenance'
                        : 'badge-active'
                  }`}
                >
                  <span className="badge-dot" />
                  {!selectedEntry.hasGps
                    ? 'Offline'
                    : selectedEntry.isStale
                      ? 'Stale GPS'
                      : 'Live GPS'}
                </span>
              )}
            </div>

            {!selectedEntry ? (
              <div style={{ padding: '2rem 0', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.84rem' }}>
                Select a bus from the list or map marker to inspect telemetry.
              </div>
            ) : (
              <>
                {/* Stale Location Warning */}
                {selectedEntry.hasGps && selectedEntry.isStale && (
                  <div
                    style={{
                      padding: '0.75rem',
                      borderRadius: '10px',
                      backgroundColor: 'var(--warning-light)',
                      border: '1px solid rgba(245, 158, 11, 0.4)',
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '0.55rem',
                    }}
                  >
                    <AlertTriangle size={16} color="#F59E0B" style={{ flexShrink: 0, marginTop: '2px' }} />
                    <div style={{ fontSize: '0.76rem', color: '#FDE68A', lineHeight: 1.4 }}>
                      <strong>Stale GPS Signal:</strong> No location update received in the last{' '}
                      {STALE_THRESHOLD_SECONDS}s (last seen {formatLastUpdate(selectedEntry.updated_at)}).
                    </div>
                  </div>
                )}

                {!selectedEntry.hasGps && (
                  <div
                    style={{
                      padding: '0.75rem',
                      borderRadius: '10px',
                      backgroundColor: 'var(--bg-main)',
                      border: '1px solid var(--border-color)',
                      fontSize: '0.78rem',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    GPS sharing is currently inactive for this vehicle.
                  </div>
                )}

                {/* Vehicle Identity */}
                <div
                  style={{
                    padding: '0.85rem',
                    borderRadius: '10px',
                    backgroundColor: 'var(--bg-main)',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  <div style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {selectedEntry.bus_number}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                    Reg: {selectedEntry.plate_number}
                  </div>
                </div>

                {/* Speed & Heading */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
                  <div
                    style={{
                      padding: '0.75rem',
                      borderRadius: '10px',
                      backgroundColor: 'var(--bg-main)',
                      border: '1px solid var(--border-color)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                      <Gauge size={13} color="#3B82F6" />
                      <span>Speed</span>
                    </div>
                    <div style={{ fontSize: '1.1rem', fontWeight: 700, marginTop: '0.2rem' }}>
                      {Math.round(selectedEntry.speed || 0)} km/h
                    </div>
                  </div>

                  <div
                    style={{
                      padding: '0.75rem',
                      borderRadius: '10px',
                      backgroundColor: 'var(--bg-main)',
                      border: '1px solid var(--border-color)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                      <Compass size={13} color="#22C55E" />
                      <span>Heading</span>
                    </div>
                    <div style={{ fontSize: '1.1rem', fontWeight: 700, marginTop: '0.2rem' }}>
                      {Math.round(selectedEntry.heading || 0)}°
                    </div>
                  </div>
                </div>

                {/* Details List */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', fontSize: '0.8rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                    <span style={{ color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                      <User size={13} /> Driver
                    </span>
                    <span style={{ color: 'var(--text-primary)', fontWeight: 600, textAlign: 'right' }}>
                      {selectedEntry.assigned_driver}
                    </span>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                    <span style={{ color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                      <RouteIcon size={13} /> Route
                    </span>
                    <span style={{ color: 'var(--text-primary)', fontWeight: 600, textAlign: 'right' }}>
                      {selectedEntry.route_name}
                    </span>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Trip Status</span>
                    <span style={{ color: selectedEntry.trip_status === 'in_progress' ? '#22C55E' : 'var(--text-secondary)', fontWeight: 600 }}>
                      {selectedEntry.trip_status === 'in_progress' ? 'In Progress' : 'Standby'}
                    </span>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>GPS Sharing</span>
                    <span style={{ color: selectedEntry.hasGps ? (selectedEntry.isStale ? '#F59E0B' : '#22C55E') : 'var(--text-secondary)', fontWeight: 600 }}>
                      {selectedEntry.hasGps ? (selectedEntry.isStale ? 'Paused / Stale' : 'Active') : 'Inactive'}
                    </span>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                    <span style={{ color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                      <MapPin size={13} /> Coordinates
                    </span>
                    <span style={{ color: 'var(--text-primary)', fontFamily: 'monospace', fontSize: '0.75rem' }}>
                      {selectedEntry.hasGps
                        ? `${Number(selectedEntry.latitude).toFixed(5)}, ${Number(selectedEntry.longitude).toFixed(5)}`
                        : '—'}
                    </span>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                    <span style={{ color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                      <Clock size={13} /> Last Update
                    </span>
                    <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                      {formatLastUpdate(selectedEntry.updated_at)}
                    </span>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
