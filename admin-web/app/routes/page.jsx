'use client';

import React, { useEffect, useState, useCallback } from 'react';
import dynamic from 'next/dynamic';
import api from '../../lib/api';
import { AdminShell } from '../../components/AdminShell';
import { Modal } from '../../components/Modal';
import {
  Plus,
  Route as RouteIcon,
  MapPin,
  Trash2,
  Clock,
  ArrowRight,
  Crosshair,
  Search,
  Pencil,
  Bus,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';

const CampusMap = dynamic(() => import('../../components/CampusMap'), { ssr: false });

// Bus Operating Area: ~60 km radius around Chikodi, Karnataka
const OPERATING_AREA_CENTER = {
  name: 'Chikodi, Karnataka',
  lat: 16.4307,
  lng: 74.5817,
};
const OPERATING_AREA_RADIUS_KM = 60;
const DEFAULT_STOP_GEOFENCE_METERS = 150;

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getDistanceFromChikodiKm(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return Number(
    haversineKm(OPERATING_AREA_CENTER.lat, OPERATING_AREA_CENTER.lng, lat, lng).toFixed(2)
  );
}

function formatOperatingAreaNote(lat, lng) {
  const dist = getDistanceFromChikodiKm(lat, lng);
  if (dist === null) return '';
  if (dist <= OPERATING_AREA_RADIUS_KM) {
    return `${dist} km from Chikodi (within ${OPERATING_AREA_RADIUS_KM} km operating area)`;
  }
  return `Warning: ${dist} km from Chikodi (outside ${OPERATING_AREA_RADIUS_KM} km operating area — you can still use this stop)`;
}

function parseCoordsOrGoogleUrl(input) {
  const text = String(input || '').trim();
  // Match raw "lat, lng"
  const rawMatch = text.match(/^(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)$/);
  if (rawMatch) {
    return { lat: parseFloat(rawMatch[1]), lng: parseFloat(rawMatch[2]) };
  }
  // Match Google Maps URLs: @lat,lng or !3dlat!4dlng or ?q=lat,lng
  const gmaps3d = text.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/);
  if (gmaps3d) {
    return { lat: parseFloat(gmaps3d[1]), lng: parseFloat(gmaps3d[2]) };
  }
  const gmapsAt = text.match(/[@?q=](-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/);
  if (gmapsAt) {
    return { lat: parseFloat(gmapsAt[1]), lng: parseFloat(gmapsAt[2]) };
  }
  return null;
}

export default function RoutesPage() {
  const [routes, setRoutes] = useState([]);
  const [buses, setBuses] = useState([]);
  const [selectedRoute, setSelectedRoute] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [routeSearch, setRouteSearch] = useState('');
  const [toast, setToast] = useState(null);

  // Modals
  const [isRouteModalOpen, setIsRouteModalOpen] = useState(false);
  const [isStopModalOpen, setIsStopModalOpen] = useState(false);
  const [editingRouteId, setEditingRouteId] = useState(null);
  const [editingStopId, setEditingStopId] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null); // { type: 'route' | 'stop', id, label }

  // Forms
  const [routeFormData, setRouteFormData] = useState({
    route_name: '',
    start_point: '',
    end_point: '',
    description: '',
  });

  const [stopFormData, setStopFormData] = useState({
    stop_name: '',
    latitude: '',
    longitude: '',
    stop_order: 1,
    estimated_arrival_minutes: 0,
    geofence_radius_meters: DEFAULT_STOP_GEOFENCE_METERS,
  });
  const [placeQuery, setPlaceQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchingPlace, setSearchingPlace] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [pickerFeedback, setPickerFeedback] = useState('');
  const [pickerCenter, setPickerCenter] = useState(null);
  const [pickerFocusKey, setPickerFocusKey] = useState(0);

  const showToast = (type, text) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  const loadRoutes = useCallback(async () => {
    try {
      setLoading(true);
      const [routesRes, busesRes] = await Promise.all([
        api.get('/routes'),
        api.get('/buses'),
      ]);
      const data = routesRes.data?.data || [];
      setRoutes(data);
      setBuses(busesRes.data?.data || []);

      setSelectedRoute((prev) => {
        if (data.length === 0) return null;
        if (!prev) return data[0];
        return data.find((r) => r.id === prev.id) || data[0];
      });
    } catch (err) {
      showToast('error', err.response?.data?.message || 'Failed to load routes.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRoutes();
  }, [loadRoutes]);

  const handleOpenCreateRoute = () => {
    setEditingRouteId(null);
    setRouteFormData({ route_name: '', start_point: '', end_point: '', description: '' });
    setIsRouteModalOpen(true);
  };

  const handleOpenEditRoute = (route) => {
    setEditingRouteId(route.id);
    setRouteFormData({
      route_name: route.route_name || '',
      start_point: route.start_point || '',
      end_point: route.end_point || '',
      description: route.description || '',
    });
    setIsRouteModalOpen(true);
  };

  const handleCreateRoute = async (e) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      if (editingRouteId) {
        await api.put(`/routes/${editingRouteId}`, routeFormData);
        showToast('success', 'Route updated successfully.');
      } else {
        await api.post('/routes', routeFormData);
        showToast('success', 'Route created successfully.');
      }
      setIsRouteModalOpen(false);
      setEditingRouteId(null);
      setRouteFormData({ route_name: '', start_point: '', end_point: '', description: '' });
      await loadRoutes();
    } catch (err) {
      showToast('error', err.response?.data?.message || err.message || 'Failed to save route.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenAddStop = () => {
    const existingStops = selectedRoute?.bus_stops || [];
    const nextOrder =
      existingStops.length > 0
        ? Math.max(...existingStops.map((s) => Number(s.stop_order) || 0)) + 1
        : 1;
    const lastStop = existingStops[existingStops.length - 1];
    const defaultLat = lastStop ? Number(lastStop.latitude) : 16.4399;
    const defaultLng = lastStop ? Number(lastStop.longitude) : 74.6099;

    setEditingStopId(null);
    setStopFormData({
      stop_name: '',
      latitude: '',
      longitude: '',
      stop_order: nextOrder,
      estimated_arrival_minutes: nextOrder * 10,
      geofence_radius_meters: DEFAULT_STOP_GEOFENCE_METERS,
    });
    setPickerFeedback('');
    setPlaceQuery('');
    setSearchResults([]);
    setPickerCenter([defaultLat, defaultLng]);
    setPickerFocusKey((k) => k + 1);
    setIsStopModalOpen(true);
  };

  const handleOpenEditStop = (stop) => {
    const lat = Number(stop.latitude);
    const lng = Number(stop.longitude);
    setEditingStopId(stop.id);
    setStopFormData({
      stop_name: stop.stop_name || '',
      latitude: String(lat),
      longitude: String(lng),
      stop_order: stop.stop_order || 1,
      estimated_arrival_minutes: stop.estimated_arrival_minutes ?? 0,
      geofence_radius_meters: stop.geofence_radius_meters ?? DEFAULT_STOP_GEOFENCE_METERS,
    });
    setPickerFeedback('Click the map or search above to update coordinates.');
    setPlaceQuery('');
    setSearchResults([]);
    setPickerCenter([lat, lng]);
    setPickerFocusKey((k) => k + 1);
    setIsStopModalOpen(true);
  };

  const handleUseCurrentGps = () => {
    if (!navigator.geolocation) {
      setPickerFeedback('Geolocation is not supported by this browser.');
      return;
    }
    setLocatingGps(true);
    setPickerFeedback('Requesting high-accuracy GPS location...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setStopFormData((prev) => ({ ...prev, latitude: String(lat), longitude: String(lng) }));
        setPickerCenter([lat, lng]);
        setPickerFocusKey((k) => k + 1);
        setPickerFeedback(`Captured GPS (±${Math.round(pos.coords.accuracy)} m). Click map to fine-tune.`);
        setLocatingGps(false);
      },
      (err) => {
        setPickerFeedback(`GPS failed: ${err.message}. Search or click directly on the map.`);
        setLocatingGps(false);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const handleSearchCampusPlace = async () => {
    const raw = placeQuery.trim();
    if (!raw) return;

    // 1. Direct coordinates or Google Maps URL support
    const directCoords = parseCoordsOrGoogleUrl(raw);
    if (directCoords) {
      const lat = Number(directCoords.lat.toFixed(6));
      const lng = Number(directCoords.lng.toFixed(6));
      setStopFormData((prev) => ({ ...prev, latitude: String(lat), longitude: String(lng) }));
      setPickerCenter([lat, lng]);
      setPickerFocusKey((k) => k + 1);
      setSearchResults([]);
      setPickerFeedback(`Pinned (${lat}, ${lng}) — ${formatOperatingAreaNote(lat, lng)}`);
      return;
    }

    try {
      setSearchingPlace(true);
      setSearchResults([]);
      setPickerFeedback(`Searching within ${OPERATING_AREA_RADIUS_KM} km of Chikodi...`);

      const res = await api.get('/routes/places/search', { params: { q: raw } });
      const results = res.data?.data || [];

      if (results.length > 0) {
        setSearchResults(results);
        const first = results[0];
        const lat = Number(parseFloat(first.lat).toFixed(6));
        const lng = Number(parseFloat(first.lng).toFixed(6));
        setStopFormData((prev) => ({ ...prev, latitude: String(lat), longitude: String(lng) }));
        setPickerCenter([lat, lng]);
        setPickerFocusKey((k) => k + 1);
        const areaNote = formatOperatingAreaNote(lat, lng);
        setPickerFeedback(
          `Centered on: ${(first.display_name || first.name || raw).split(',').slice(0, 3).join(', ')} — ${areaNote}`
        );
      } else {
        setPickerFeedback(
          'Exact place not found. Try a town/landmark name, paste a Google Maps link or "lat, lng", or click the map.'
        );
      }
    } catch (err) {
      setPickerFeedback(
        err.response?.data?.message ||
          'Search unavailable. Paste a Google Maps link / coordinates or click directly on the map.'
      );
    } finally {
      setSearchingPlace(false);
    }
  };

  const handleCreateStop = async (e) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      if (editingStopId) {
        await api.put(`/routes/stops/${editingStopId}`, stopFormData);
        showToast('success', 'Bus stop updated.');
      } else {
        await api.post(`/routes/${selectedRoute.id}/stops`, stopFormData);
        showToast('success', 'Bus stop added.');
      }
      setIsStopModalOpen(false);
      setEditingStopId(null);
      await loadRoutes();
    } catch (err) {
      showToast('error', err.response?.data?.message || err.response?.data?.error || 'Failed to save stop.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    try {
      setSubmitting(true);
      if (confirmDelete.type === 'route') {
        await api.delete(`/routes/${confirmDelete.id}`);
        setSelectedRoute(null);
        showToast('success', 'Route deleted.');
      } else {
        await api.delete(`/routes/stops/${confirmDelete.id}`);
        showToast('success', 'Bus stop removed.');
      }
      setConfirmDelete(null);
      await loadRoutes();
    } catch (err) {
      showToast('error', err.response?.data?.message || 'Delete operation failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const getAssignedBuses = (routeId) => buses.filter((b) => b.route_id === routeId);

  const filteredRoutes = routes.filter((r) => {
    const q = routeSearch.toLowerCase();
    return (
      r.route_name.toLowerCase().includes(q) ||
      r.start_point.toLowerCase().includes(q) ||
      r.end_point.toLowerCase().includes(q)
    );
  });

  const selectedAssignedBuses = selectedRoute ? getAssignedBuses(selectedRoute.id) : [];
  const selectedRouteActive = selectedAssignedBuses.some((b) => b.status === 'active');

  return (
    <AdminShell>
      <div className="page-body">
        {/* Header */}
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
            <h1>Route Management</h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginTop: '0.2rem' }}>
              Configure transit corridors, map waypoints, and track assigned fleet vehicles.
            </p>
          </div>
          <button type="button" onClick={handleOpenCreateRoute} className="btn btn-primary btn-sm">
            <Plus size={15} />
            <span>Create Route</span>
          </button>
        </div>

        {toast && (
          <div
            className="card"
            style={{
              marginBottom: '1.25rem',
              padding: '0.85rem 1.1rem',
              borderColor: toast.type === 'success' ? 'rgba(34, 197, 94, 0.45)' : 'rgba(239, 68, 68, 0.45)',
              backgroundColor: toast.type === 'success' ? 'var(--success-light)' : 'var(--danger-light)',
              display: 'flex',
              alignItems: 'center',
              gap: '0.6rem',
            }}
          >
            {toast.type === 'success' ? <CheckCircle2 size={16} color="#22C55E" /> : <AlertTriangle size={16} color="#EF4444" />}
            <span style={{ fontSize: '0.85rem', color: toast.type === 'success' ? '#86EFAC' : '#FCA5A5', fontWeight: 500 }}>
              {toast.text}
            </span>
          </div>
        )}

        <div className="routes-workspace-grid">
          {/* Left Column: Routes Directory */}
          <div className="card" style={{ padding: '1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
              <h3 style={{ fontSize: '0.92rem' }}>Routes ({filteredRoutes.length})</h3>
            </div>

            <div style={{ position: 'relative', marginBottom: '0.85rem' }}>
              <Search
                size={14}
                color="var(--text-secondary)"
                style={{ position: 'absolute', left: '0.7rem', top: '50%', transform: 'translateY(-50%)' }}
              />
              <input
                type="text"
                className="form-control"
                placeholder="Search routes..."
                value={routeSearch}
                onChange={(e) => setRouteSearch(e.target.value)}
                style={{ paddingLeft: '2.1rem', fontSize: '0.8rem', paddingTop: '0.45rem', paddingBottom: '0.45rem' }}
              />
            </div>

            {loading ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                {[1, 2, 3].map((i) => (
                  <div key={i} className="skeleton" style={{ height: '78px', borderRadius: '10px' }} />
                ))}
              </div>
            ) : filteredRoutes.length === 0 ? (
              <div style={{ padding: '2rem 0.5rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.84rem' }}>
                No routes found.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', maxHeight: '620px', overflowY: 'auto' }}>
                {filteredRoutes.map((route) => {
                  const isSelected = selectedRoute?.id === route.id;
                  const assigned = getAssignedBuses(route.id);
                  const isActive = assigned.some((b) => b.status === 'active');

                  return (
                    <button
                      key={route.id}
                      type="button"
                      onClick={() => setSelectedRoute(route)}
                      style={{
                        textAlign: 'left',
                        padding: '0.85rem 0.95rem',
                        borderRadius: '10px',
                        cursor: 'pointer',
                        border: isSelected ? '1px solid #3B82F6' : '1px solid var(--border-color)',
                        backgroundColor: isSelected ? 'rgba(59, 130, 246, 0.14)' : 'var(--bg-main)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.35rem',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: '0.5rem' }}>
                        <span style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                          {route.route_name}
                        </span>
                        <span className={`badge ${isActive ? 'badge-active' : 'badge-inactive'}`} style={{ fontSize: '0.65rem', padding: '0.15rem 0.45rem' }}>
                          {isActive ? 'Active' : 'Standby'}
                        </span>
                      </div>

                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                        <span>{route.start_point}</span>
                        <ArrowRight size={11} color="#3B82F6" />
                        <span>{route.end_point}</span>
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', color: '#64748B', marginTop: '0.15rem' }}>
                        <span>{route.bus_stops?.length || 0} stops</span>
                        <span>
                          {assigned.length > 0
                            ? assigned.map((b) => b.bus_number).join(', ')
                            : 'No bus assigned'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Column: Route Details & Stops */}
          {selectedRoute ? (
            <div className="card">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  marginBottom: '1.25rem',
                  paddingBottom: '1.1rem',
                  borderBottom: '1px solid var(--border-color)',
                  flexWrap: 'wrap',
                  gap: '1rem',
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                    <div
                      style={{
                        width: '34px',
                        height: '34px',
                        borderRadius: '8px',
                        backgroundColor: 'var(--primary-light)',
                        color: 'var(--primary)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <RouteIcon size={17} />
                    </div>
                    <h2>{selectedRoute.route_name}</h2>
                    <span className={`badge ${selectedRouteActive ? 'badge-active' : 'badge-inactive'}`}>
                      <span className="badge-dot" />
                      {selectedRouteActive ? 'Active' : 'Standby'}
                    </span>
                  </div>

                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.84rem', marginTop: '0.4rem' }}>
                    {selectedRoute.description || 'Campus transit corridor.'}
                  </p>

                  <div style={{ display: 'flex', gap: '1.25rem', marginTop: '0.75rem', fontSize: '0.8rem', flexWrap: 'wrap' }}>
                    <div>
                      <span style={{ color: 'var(--text-secondary)' }}>Origin: </span>
                      <strong style={{ color: 'var(--text-primary)' }}>{selectedRoute.start_point}</strong>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-secondary)' }}>Destination: </span>
                      <strong style={{ color: 'var(--text-primary)' }}>{selectedRoute.end_point}</strong>
                    </div>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                      <Bus size={13} color="#3B82F6" />
                      <span style={{ color: 'var(--text-secondary)' }}>Assigned Bus: </span>
                      <strong style={{ color: 'var(--text-primary)' }}>
                        {selectedAssignedBuses.length > 0
                          ? selectedAssignedBuses.map((b) => b.bus_number).join(', ')
                          : 'Unassigned'}
                      </strong>
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button type="button" onClick={handleOpenAddStop} className="btn btn-primary btn-sm">
                    <Plus size={14} />
                    <span>Add Stop</span>
                  </button>
                  <button type="button" onClick={() => handleOpenEditRoute(selectedRoute)} className="btn btn-secondary btn-sm">
                    <Pencil size={14} />
                    <span>Edit Route</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmDelete({
                        type: 'route',
                        id: selectedRoute.id,
                        label: selectedRoute.route_name,
                      })
                    }
                    className="btn btn-danger btn-sm"
                  >
                    <Trash2 size={14} />
                    <span>Delete</span>
                  </button>
                </div>
              </div>

              {selectedRoute.bus_stops?.length > 0 && (
                <div style={{ marginBottom: '1.25rem', borderRadius: '12px', overflow: 'hidden', border: '1px solid var(--border-color)', height: '250px' }}>
                  <CampusMap stops={selectedRoute.bus_stops} height={250} zoom={13} />
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem' }}>
                <h3 style={{ fontSize: '0.95rem' }}>Sequenced Route Stops</h3>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  {selectedRoute.bus_stops?.length || 0} stops
                </span>
              </div>

              <div className="table-container">
                <table>
                  <thead>
                    <tr>
                      <th style={{ width: '60px' }}>Seq</th>
                      <th>Bus Stop Name</th>
                      <th>Coordinates</th>
                      <th>Est. Arrival</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {!selectedRoute.bus_stops || selectedRoute.bus_stops.length === 0 ? (
                      <tr>
                        <td colSpan="5" style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-secondary)' }}>
                          No stops added yet. Click &quot;Add Stop&quot; above.
                        </td>
                      </tr>
                    ) : (
                      selectedRoute.bus_stops.map((stop) => (
                        <tr key={stop.id}>
                          <td>
                            <span
                              style={{
                                width: '24px',
                                height: '24px',
                                borderRadius: '50%',
                                backgroundColor: 'var(--primary)',
                                color: '#FFFFFF',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                              }}
                            >
                              {stop.stop_order}
                            </span>
                          </td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600 }}>
                              <MapPin size={15} color="#3B82F6" />
                              <span>{stop.stop_name}</span>
                            </div>
                          </td>
                          <td>
                            <code style={{ fontSize: '0.76rem', backgroundColor: 'var(--bg-main)', padding: '0.2rem 0.45rem', borderRadius: '6px', border: '1px solid var(--border-color)' }}>
                              {Number(stop.latitude).toFixed(4)}, {Number(stop.longitude).toFixed(4)}
                            </code>
                          </td>
                          <td>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                              <Clock size={13} color="#3B82F6" />
                              <span>+{stop.estimated_arrival_minutes} mins</span>
                            </div>
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <div style={{ display: 'inline-flex', gap: '0.4rem' }}>
                              <button
                                type="button"
                                onClick={() => handleOpenEditStop(stop)}
                                className="btn btn-secondary btn-sm btn-icon"
                                title="Edit Stop"
                              >
                                <Pencil size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmDelete({
                                    type: 'stop',
                                    id: stop.id,
                                    label: stop.stop_name,
                                  })
                                }
                                className="btn btn-danger btn-sm btn-icon"
                                title="Remove Stop"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="card" style={{ textAlign: 'center', padding: '4rem', color: 'var(--text-secondary)' }}>
              Select a route from the directory to view or edit stops.
            </div>
          )}
        </div>

        {/* Add / Edit Route Modal */}
        <Modal
          isOpen={isRouteModalOpen}
          onClose={() => setIsRouteModalOpen(false)}
          title={editingRouteId ? 'Edit Transit Route' : 'Create New Route'}
        >
          <form onSubmit={handleCreateRoute}>
            <div className="modal-body">
              <div className="form-group">
                <label className="form-label">Route Name</label>
                <input
                  type="text"
                  required
                  className="form-control"
                  placeholder="e.g. Route 2: Rayabag - KLECET Campus"
                  value={routeFormData.route_name}
                  onChange={(e) => setRouteFormData({ ...routeFormData, route_name: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Starting Point</label>
                <input
                  type="text"
                  required
                  className="form-control"
                  placeholder="e.g. Rayabag"
                  value={routeFormData.start_point}
                  onChange={(e) => setRouteFormData({ ...routeFormData, start_point: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Destination / Campus Gate</label>
                <input
                  type="text"
                  required
                  className="form-control"
                  placeholder="e.g. KLECET Campus"
                  value={routeFormData.end_point}
                  onChange={(e) => setRouteFormData({ ...routeFormData, end_point: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Description &amp; Notes</label>
                <textarea
                  rows={3}
                  className="form-control"
                  placeholder="Optional route summary..."
                  value={routeFormData.description}
                  onChange={(e) => setRouteFormData({ ...routeFormData, description: e.target.value })}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" onClick={() => setIsRouteModalOpen(false)} className="btn btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={submitting} className="btn btn-primary">
                {submitting ? 'Saving...' : editingRouteId ? 'Update Route' : 'Save Route'}
              </button>
            </div>
          </form>
        </Modal>

        {/* Add / Edit Stop Modal */}
        <Modal
          isOpen={isStopModalOpen}
          onClose={() => setIsStopModalOpen(false)}
          title={
            editingStopId
              ? `Edit Stop — ${selectedRoute?.route_name || 'Route'}`
              : `Add Stop — ${selectedRoute?.route_name || 'Route'}`
          }
        >
          <form onSubmit={handleCreateStop}>
            <div className="modal-body">
              <div className="form-group">
                <label className="form-label">Stop Landmark Name</label>
                <input
                  type="text"
                  required
                  className="form-control"
                  placeholder="e.g. Ankali"
                  value={stopFormData.stop_name}
                  onChange={(e) => setStopFormData({ ...stopFormData, stop_name: e.target.value })}
                />
              </div>

              <div style={{ marginBottom: '0.85rem' }}>
                <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem', flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    className="form-control"
                    style={{ flex: 1, minWidth: '180px' }}
                    placeholder="Search place, or paste Google Maps link / lat, lng..."
                    value={placeQuery}
                    onChange={(e) => setPlaceQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSearchCampusPlace();
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleSearchCampusPlace}
                    disabled={searchingPlace}
                    className="btn btn-secondary btn-sm"
                  >
                    <Search size={14} />
                    <span>{searchingPlace ? 'Finding...' : 'Find'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleUseCurrentGps}
                    disabled={locatingGps}
                    className="btn btn-secondary btn-sm"
                  >
                    <Crosshair size={14} />
                    <span>{locatingGps ? 'Locating...' : 'My GPS'}</span>
                  </button>
                </div>

                {searchResults.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginBottom: '0.5rem', maxHeight: '110px', overflowY: 'auto' }}>
                    {searchResults.map((item) => (
                      <button
                        key={item.place_id}
                        type="button"
                        onClick={() => {
                          const lat = Number(parseFloat(item.lat).toFixed(6));
                          const lng = Number(parseFloat(item.lng ?? item.lon).toFixed(6));
                          setStopFormData((prev) => ({ ...prev, latitude: String(lat), longitude: String(lng) }));
                          setPickerCenter([lat, lng]);
                          setPickerFocusKey((k) => k + 1);
                          setPickerFeedback(
                            `Selected: ${(item.display_name || item.name).split(',').slice(0, 3).join(', ')} — ${formatOperatingAreaNote(lat, lng)}`
                          );
                        }}
                        style={{
                          textAlign: 'left',
                          padding: '0.4rem 0.65rem',
                          borderRadius: '8px',
                          border: '1px solid var(--border-color)',
                          backgroundColor: 'var(--bg-main)',
                          fontSize: '0.75rem',
                          color: 'var(--text-primary)',
                          cursor: 'pointer',
                        }}
                      >
                        <span>
                          {(item.display_name || item.name).split(',').slice(0, 4).join(', ')}
                        </span>
                        {item.distance_from_chikodi_km !== undefined && (
                          <span
                            style={{
                              marginLeft: '0.45rem',
                              fontWeight: 600,
                              color: item.within_operating_area ? '#22C55E' : '#F59E0B',
                            }}
                          >
                            ({item.distance_from_chikodi_km} km{item.within_operating_area ? '' : ' • outside 60 km'})
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}

                {pickerFeedback && (
                  <div style={{ fontSize: '0.74rem', color: 'var(--primary)', marginBottom: '0.45rem' }}>
                    {pickerFeedback}
                  </div>
                )}

                <div
                  style={{
                    position: 'relative',
                    width: '100%',
                    maxWidth: '100%',
                    height: '210px',
                    borderRadius: '10px',
                    overflow: 'hidden',
                    boxSizing: 'border-box',
                    isolation: 'isolate',
                    zIndex: 1,
                    border: '1px solid var(--border-color)',
                  }}
                >
                  <CampusMap
                    stops={selectedRoute?.bus_stops || []}
                    pickerPosition={
                      stopFormData.latitude && stopFormData.longitude
                        ? { lat: stopFormData.latitude, lng: stopFormData.longitude }
                        : null
                    }
                    onPickLocation={({ lat, lng }) => {
                      setStopFormData((prev) => ({ ...prev, latitude: String(lat), longitude: String(lng) }));
                      setPickerFeedback(`Selected (${lat}, ${lng}) — ${formatOperatingAreaNote(lat, lng)}`);
                    }}
                    center={pickerCenter}
                    zoom={15}
                    height={210}
                    focusKey={pickerFocusKey}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div className="form-group">
                  <label className="form-label">Latitude</label>
                  <input
                    type="number"
                    step="any"
                    required
                    className="form-control"
                    value={stopFormData.latitude}
                    onChange={(e) => setStopFormData({ ...stopFormData, latitude: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Longitude</label>
                  <input
                    type="number"
                    step="any"
                    required
                    className="form-control"
                    value={stopFormData.longitude}
                    onChange={(e) => setStopFormData({ ...stopFormData, longitude: e.target.value })}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '1rem' }}>
                <div className="form-group">
                  <label className="form-label">Stop Sequence Order</label>
                  <input
                    type="number"
                    min="1"
                    required
                    className="form-control"
                    value={stopFormData.stop_order}
                    onChange={(e) => setStopFormData({ ...stopFormData, stop_order: parseInt(e.target.value, 10) || 1 })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Est. Mins from Start</label>
                  <input
                    type="number"
                    min="0"
                    required
                    className="form-control"
                    value={stopFormData.estimated_arrival_minutes}
                    onChange={(e) => setStopFormData({ ...stopFormData, estimated_arrival_minutes: parseInt(e.target.value, 10) || 0 })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Stop Geofence (m)</label>
                  <input
                    type="number"
                    min="20"
                    max="5000"
                    required
                    className="form-control"
                    value={stopFormData.geofence_radius_meters}
                    onChange={(e) =>
                      setStopFormData({
                        ...stopFormData,
                        geofence_radius_meters: parseInt(e.target.value, 10) || DEFAULT_STOP_GEOFENCE_METERS,
                      })
                    }
                  />
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" onClick={() => setIsStopModalOpen(false)} className="btn btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={submitting} className="btn btn-primary">
                {submitting ? 'Saving...' : editingStopId ? 'Update Stop' : 'Add Stop Point'}
              </button>
            </div>
          </form>
        </Modal>

        {/* Delete Confirmation Modal */}
        <Modal
          isOpen={Boolean(confirmDelete)}
          onClose={() => setConfirmDelete(null)}
          title={confirmDelete?.type === 'route' ? 'Confirm Route Deletion' : 'Confirm Stop Removal'}
        >
          <div className="modal-body">
            <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              Are you sure you want to remove <strong style={{ color: 'var(--text-primary)' }}>{confirmDelete?.label}</strong>?
              {confirmDelete?.type === 'route' ? ' All associated stops on this route will also be deleted.' : ''}
            </p>
          </div>
          <div className="modal-footer">
            <button type="button" onClick={() => setConfirmDelete(null)} className="btn btn-secondary">
              Cancel
            </button>
            <button type="button" onClick={handleConfirmDelete} disabled={submitting} className="btn btn-danger">
              {submitting ? 'Removing...' : 'Confirm Delete'}
            </button>
          </div>
        </Modal>
      </div>
    </AdminShell>
  );
}
