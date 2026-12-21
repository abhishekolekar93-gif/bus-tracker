'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import api from '../../lib/api';
import { AdminShell } from '../../components/AdminShell';
import { Modal } from '../../components/Modal';
import {
  Plus,
  Phone,
  Mail,
  Copy,
  Check,
  Search,
  Bus,
  Route as RouteIcon,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';

export default function DriversPage() {
  const [drivers, setDrivers] = useState([]);
  const [buses, setBuses] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [availabilityFilter, setAvailabilityFilter] = useState('all'); // 'all' | 'available' | 'unavailable'
  const [toast, setToast] = useState(null);

  const [formData, setFormData] = useState({
    driver_code: '',
    email: '',
    password: '',
    full_name: '',
    phone_number: '',
    license_number: '',
    bus_id: '',
    route_id: '',
  });

  const showToast = (type, text) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  const loadDrivers = useCallback(async () => {
    try {
      setLoading(true);
      const [drvRes, busRes, routeRes] = await Promise.all([
        api.get('/auth/drivers'),
        api.get('/buses').catch(() => ({ data: { data: [] } })),
        api.get('/routes').catch(() => ({ data: { data: [] } })),
      ]);

      setDrivers(drvRes.data?.data || []);
      setBuses(busRes.data?.data || []);
      setRoutes(routeRes.data?.data || []);
    } catch (err) {
      showToast('error', err.response?.data?.message || err.message || 'Failed to fetch drivers.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDrivers();
  }, [loadDrivers]);

  const handleCopyId = (id) => {
    navigator.clipboard.writeText(id);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleRegisterDriver = async (e) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      await api.post('/auth/register-driver', formData);
      showToast('success', `${formData.full_name} registered successfully.`);
      setIsModalOpen(false);
      setFormData({
        driver_code: '',
        email: '',
        password: '',
        full_name: '',
        phone_number: '',
        license_number: '',
        bus_id: '',
        route_id: '',
      });
      await loadDrivers();
    } catch (err) {
      showToast('error', err.response?.data?.message || err.message || 'Failed to register driver.');
    } finally {
      setSubmitting(false);
    }
  };

  const getDriverAssignment = (driver) => {
    if (driver.assignment) return driver.assignment;
    const byId = buses.find((b) => b.assigned_driver_id === driver.id);
    if (byId) return byId;
    const fullName = driver.profile?.full_name;
    if (!fullName) return null;
    return buses.find((b) => b.assigned_driver === fullName) || null;
  };

  const filteredDrivers = drivers.filter((d) => {
    const q = searchTerm.toLowerCase();
    const matchesSearch =
      d.profile?.full_name?.toLowerCase().includes(q) ||
      d.profile?.email?.toLowerCase().includes(q) ||
      d.driver_code?.toLowerCase().includes(q) ||
      d.license_number?.toLowerCase().includes(q);

    if (!matchesSearch) return false;
    if (availabilityFilter === 'available') return d.is_available;
    if (availabilityFilter === 'unavailable') return !d.is_available;
    return true;
  });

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
            <h1>Driver Management</h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginTop: '0.2rem' }}>
              Register drivers, verify licenses, and monitor assigned vehicles &amp; availability.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.6rem' }}>
            <button type="button" onClick={loadDrivers} disabled={loading} className="btn btn-secondary btn-sm">
              <RefreshCw size={14} />
              <span>Refresh</span>
            </button>
            <button type="button" onClick={() => setIsModalOpen(true)} className="btn btn-primary btn-sm">
              <Plus size={15} />
              <span>Register Driver</span>
            </button>
          </div>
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

        {/* Search & Filter */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '1rem',
            marginBottom: '1.25rem',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ position: 'relative', width: '320px', maxWidth: '100%' }}>
            <Search
              size={15}
              color="var(--text-secondary)"
              style={{ position: 'absolute', left: '0.8rem', top: '50%', transform: 'translateY(-50%)' }}
            />
            <input
              type="text"
              placeholder="Search driver name, email, license..."
              className="form-control"
              style={{ paddingLeft: '2.3rem' }}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', gap: '0.4rem' }}>
            {[
              { key: 'all', label: 'All' },
              { key: 'available', label: 'Available' },
              { key: 'unavailable', label: 'Unavailable' },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setAvailabilityFilter(tab.key)}
                className={`btn btn-sm ${availabilityFilter === tab.key ? 'btn-primary' : 'btn-secondary'}`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Drivers Table */}
        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Driver</th>
                <th>Contact Details</th>
                <th>Assigned Bus &amp; Route</th>
                <th>Availability</th>
                <th style={{ textAlign: 'right' }}>Driver ID</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                [1, 2, 3].map((i) => (
                  <tr key={i}>
                    <td><div className="skeleton" style={{ height: '24px', width: '150px' }} /></td>
                    <td><div className="skeleton" style={{ height: '24px', width: '170px' }} /></td>
                    <td><div className="skeleton" style={{ height: '24px', width: '160px' }} /></td>
                    <td><div className="skeleton" style={{ height: '22px', width: '90px', borderRadius: '999px' }} /></td>
                    <td><div className="skeleton" style={{ height: '26px', width: '90px', marginLeft: 'auto' }} /></td>
                  </tr>
                ))
              ) : filteredDrivers.length === 0 ? (
                <tr>
                  <td colSpan="5" style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-secondary)' }}>
                    No drivers found.
                  </td>
                </tr>
              ) : (
                filteredDrivers.map((d) => {
                  const assignment = getDriverAssignment(d);
                  return (
                    <tr key={d.id}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                          <div
                            style={{
                              width: '36px',
                              height: '36px',
                              borderRadius: '50%',
                              backgroundColor: 'var(--primary-light)',
                              color: 'var(--primary)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontWeight: 700,
                              fontSize: '0.85rem',
                            }}
                          >
                            {d.profile?.full_name?.charAt(0)?.toUpperCase() || 'D'}
                          </div>
                          <div>
                            <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                              {d.profile?.full_name || 'Driver'}
                            </div>
                            <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
                              {d.driver_code ? `ID: ${d.driver_code} • ` : ''}License: {d.license_number}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', fontSize: '0.8rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'var(--text-primary)' }}>
                            <Mail size={13} color="var(--text-secondary)" />
                            <span>{d.profile?.email || '—'}</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'var(--text-secondary)' }}>
                            <Phone size={13} />
                            <span>{d.profile?.phone_number || 'No phone'}</span>
                          </div>
                        </div>
                      </td>

                      <td>
                        {assignment ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', fontSize: '0.8rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                              <Bus size={13} color="#3B82F6" />
                              <span>{assignment.bus_number}</span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
                              <RouteIcon size={12} />
                              <span>{assignment.route_name || 'No route assigned'}</span>
                            </div>
                          </div>
                        ) : (
                          <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>Unassigned</span>
                        )}
                      </td>

                      <td>
                        <span className={`badge ${d.is_available ? 'badge-active' : 'badge-inactive'}`}>
                          <span className="badge-dot" />
                          {d.is_available ? 'Available' : 'Unavailable'}
                        </span>
                      </td>

                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          onClick={() => handleCopyId(d.id)}
                          className="btn btn-secondary btn-sm"
                          title="Copy Driver UUID"
                        >
                          {copiedId === d.id ? <Check size={13} color="#22C55E" /> : <Copy size={13} />}
                          <span>{copiedId === d.id ? 'Copied' : `${d.id.slice(0, 8)}...`}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Register Driver Modal */}
        <Modal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          title="Register New Driver"
        >
          <form onSubmit={handleRegisterDriver}>
            <div className="modal-body">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div className="form-group">
                  <label className="form-label">Driver Name</label>
                  <input
                    type="text"
                    required
                    className="form-control"
                    placeholder="e.g. Rajesh Kumar"
                    value={formData.full_name}
                    onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Unique Driver ID</label>
                  <input
                    type="text"
                    required
                    className="form-control"
                    placeholder="e.g. DRV-01"
                    value={formData.driver_code}
                    onChange={(e) => setFormData({ ...formData, driver_code: e.target.value })}
                  />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Email Address</label>
                <input
                  type="email"
                  required
                  className="form-control"
                  placeholder="driver@college.edu"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label className="form-label">Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  className="form-control"
                  placeholder="Min. 6 characters"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div className="form-group">
                  <label className="form-label">Mobile Number</label>
                  <input
                    type="tel"
                    className="form-control"
                    placeholder="+91 9876543210"
                    value={formData.phone_number}
                    onChange={(e) => setFormData({ ...formData, phone_number: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">License Number</label>
                  <input
                    type="text"
                    required
                    className="form-control"
                    placeholder="KA-23-201900123"
                    value={formData.license_number}
                    onChange={(e) => setFormData({ ...formData, license_number: e.target.value })}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div className="form-group">
                  <label className="form-label">Assigned Bus (Optional)</label>
                  <select
                    className="form-control"
                    value={formData.bus_id}
                    onChange={(e) => {
                      const busId = e.target.value;
                      const matchedBus = buses.find((b) => b.id === busId);
                      setFormData({
                        ...formData,
                        bus_id: busId,
                        route_id: matchedBus?.route_id || formData.route_id || routes[0]?.id || '',
                      });
                    }}
                  >
                    <option value="">Unassigned (Assign later)</option>
                    {buses.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bus_number} ({b.plate_number})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Assigned Route</label>
                  <select
                    className="form-control"
                    disabled={!formData.bus_id}
                    value={formData.route_id}
                    onChange={(e) => setFormData({ ...formData, route_id: e.target.value })}
                  >
                    <option value="">Select Route</option>
                    {routes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.route_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" onClick={() => setIsModalOpen(false)} className="btn btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={submitting} className="btn btn-primary">
                {submitting ? 'Registering...' : 'Register Driver'}
              </button>
            </div>
          </form>
        </Modal>
      </div>
    </AdminShell>
  );
}
