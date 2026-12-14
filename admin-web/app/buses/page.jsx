'use client';

import React, { useEffect, useState, useCallback } from 'react';
import api from '../../lib/api';
import { supabase } from '../../lib/supabase';
import { AdminShell } from '../../components/AdminShell';
import { Modal } from '../../components/Modal';
import {
  Plus,
  Edit2,
  Trash2,
  UserCheck,
  Bus,
  Search,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';

export default function BusesPage() {
  const [buses, setBuses] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  // Notifications
  const [toast, setToast] = useState(null); // { type: 'success' | 'error', text: string }

  // Modals
  const [isBusModalOpen, setIsBusModalOpen] = useState(false);
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [busToDelete, setBusToDelete] = useState(null);
  const [editingBus, setEditingBus] = useState(null);
  const [selectedBusForAssign, setSelectedBusForAssign] = useState(null);

  // Form State
  const [formData, setFormData] = useState({
    bus_number: '',
    plate_number: '',
    capacity: 40,
    status: 'inactive',
  });

  const [assignData, setAssignData] = useState({
    driver_id: '',
    route_id: '',
  });

  const showToast = (type, text) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  const loadAllData = useCallback(async () => {
    try {
      setLoading(true);
      const [busRes, routeRes, drvRes] = await Promise.all([
        api.get('/buses'),
        api.get('/routes'),
        supabase
          .from('drivers')
          .select('id, license_number, profile:profiles(full_name)')
          .order('created_at', { ascending: false }),
      ]);

      setBuses(busRes.data?.data || []);
      setRoutes(routeRes.data?.data || []);
      if (!drvRes.error) setDrivers(drvRes.data || []);
    } catch (err) {
      showToast(
        'error',
        err.response?.data?.message || err.message || 'Failed to load fleet data.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAllData();
  }, [loadAllData]);

  const handleOpenAddModal = () => {
    setEditingBus(null);
    setFormData({
      bus_number: '',
      plate_number: '',
      capacity: 40,
      status: 'inactive',
    });
    setIsBusModalOpen(true);
  };

  const handleOpenEditModal = (bus) => {
    setEditingBus(bus);
    setFormData({
      bus_number: bus.bus_number,
      plate_number: bus.plate_number,
      capacity: bus.capacity,
      status: bus.status,
    });
    setIsBusModalOpen(true);
  };

  const handleSaveBus = async (e) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      if (editingBus) {
        await api.put(`/buses/${editingBus.id}`, formData);
        showToast('success', `${formData.bus_number} updated successfully.`);
      } else {
        await api.post('/buses', formData);
        showToast('success', `${formData.bus_number} registered successfully.`);
      }
      setIsBusModalOpen(false);
      await loadAllData();
    } catch (err) {
      showToast('error', err.response?.data?.message || 'Failed to save bus.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!busToDelete) return;
    try {
      setSubmitting(true);
      await api.delete(`/buses/${busToDelete.id}`);
      showToast('success', `${busToDelete.bus_number} deleted.`);
      setBusToDelete(null);
      await loadAllData();
    } catch (err) {
      showToast('error', err.response?.data?.message || 'Failed to delete bus.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenAssignModal = (bus) => {
    setSelectedBusForAssign(bus);
    setAssignData({
      driver_id: '',
      route_id: bus.route_id || '',
    });
    setIsAssignModalOpen(true);
  };

  const handleSaveAssignment = async (e) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      await api.post(`/buses/${selectedBusForAssign.id}/assign`, assignData);
      showToast('success', `Route & driver assigned to ${selectedBusForAssign.bus_number}.`);
      setIsAssignModalOpen(false);
      await loadAllData();
    } catch (err) {
      showToast('error', err.response?.data?.message || 'Failed to assign driver/route.');
    } finally {
      setSubmitting(false);
    }
  };

  const filteredBuses = buses.filter((b) => {
    const q = searchTerm.toLowerCase();
    const matchesSearch =
      b.bus_number.toLowerCase().includes(q) ||
      b.plate_number.toLowerCase().includes(q) ||
      (b.route_name && b.route_name.toLowerCase().includes(q)) ||
      (b.assigned_driver && b.assigned_driver.toLowerCase().includes(q));

    const matchesStatus = statusFilter === 'all' ? true : b.status === statusFilter;
    return matchesSearch && matchesStatus;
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
            <h1>Bus Management</h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginTop: '0.2rem' }}>
              Register vehicles, monitor operational status, and assign routes &amp; drivers.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.6rem' }}>
            <button type="button" onClick={loadAllData} disabled={loading} className="btn btn-secondary btn-sm">
              <RefreshCw size={14} />
              <span>Refresh</span>
            </button>
            <button type="button" onClick={handleOpenAddModal} className="btn btn-primary btn-sm">
              <Plus size={15} />
              <span>Add Bus</span>
            </button>
          </div>
        </div>

        {/* Toast Notification */}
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
            {toast.type === 'success' ? (
              <CheckCircle2 size={16} color="#22C55E" />
            ) : (
              <AlertTriangle size={16} color="#EF4444" />
            )}
            <span style={{ fontSize: '0.85rem', color: toast.type === 'success' ? '#86EFAC' : '#FCA5A5', fontWeight: 500 }}>
              {toast.text}
            </span>
          </div>
        )}

        {/* Filter & Search Bar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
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
              placeholder="Search bus number, plate, route, driver..."
              className="form-control"
              style={{ paddingLeft: '2.3rem' }}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
            {['all', 'active', 'inactive', 'maintenance'].map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`btn btn-sm ${statusFilter === status ? 'btn-primary' : 'btn-secondary'}`}
                style={{ textTransform: 'capitalize' }}
              >
                {status}
              </button>
            ))}
          </div>
        </div>

        {/* Data Table */}
        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Bus Number</th>
                <th>Assigned Route</th>
                <th>Driver</th>
                <th>Bus Status</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                [1, 2, 3, 4].map((i) => (
                  <tr key={i}>
                    <td><div className="skeleton" style={{ height: '20px', width: '120px' }} /></td>
                    <td><div className="skeleton" style={{ height: '20px', width: '160px' }} /></td>
                    <td><div className="skeleton" style={{ height: '20px', width: '120px' }} /></td>
                    <td><div className="skeleton" style={{ height: '22px', width: '80px', borderRadius: '999px' }} /></td>
                    <td><div className="skeleton" style={{ height: '28px', width: '140px', marginLeft: 'auto' }} /></td>
                  </tr>
                ))
              ) : filteredBuses.length === 0 ? (
                <tr>
                  <td colSpan="5" style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-secondary)' }}>
                    No buses found matching your criteria.
                  </td>
                </tr>
              ) : (
                filteredBuses.map((bus) => (
                  <tr key={bus.id}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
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
                          <Bus size={16} />
                        </div>
                        <div>
                          <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{bus.bus_number}</div>
                          <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
                            {bus.plate_number} • {bus.capacity} seats
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      {bus.route_name ? (
                        <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{bus.route_name}</span>
                      ) : (
                        <span style={{ color: 'var(--text-secondary)' }}>Unassigned</span>
                      )}
                    </td>
                    <td>
                      {bus.assigned_driver ? (
                        <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{bus.assigned_driver}</span>
                      ) : (
                        <span style={{ color: 'var(--text-secondary)' }}>Unassigned</span>
                      )}
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          bus.status === 'active'
                            ? 'badge-active'
                            : bus.status === 'maintenance'
                              ? 'badge-maintenance'
                              : 'badge-inactive'
                        }`}
                      >
                        <span className="badge-dot" />
                        <span style={{ textTransform: 'capitalize' }}>{bus.status}</span>
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: '0.45rem' }}>
                        <button
                          type="button"
                          onClick={() => handleOpenAssignModal(bus)}
                          className="btn btn-secondary btn-sm"
                          title="Assign Route & Driver"
                        >
                          <UserCheck size={14} />
                          <span>Assign</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(bus)}
                          className="btn btn-secondary btn-sm btn-icon"
                          title="Edit Bus"
                        >
                          <Edit2 size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setBusToDelete(bus)}
                          className="btn btn-danger btn-sm btn-icon"
                          title="Delete Bus"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Add / Edit Bus Modal */}
        <Modal
          isOpen={isBusModalOpen}
          onClose={() => setIsBusModalOpen(false)}
          title={editingBus ? `Edit ${editingBus.bus_number}` : 'Register New Bus'}
        >
          <form onSubmit={handleSaveBus}>
            <div className="modal-body">
              <div className="form-group">
                <label className="form-label">Bus Number / Identifier</label>
                <input
                  type="text"
                  required
                  className="form-control"
                  placeholder="e.g. BUS-101"
                  value={formData.bus_number}
                  onChange={(e) => setFormData({ ...formData, bus_number: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label className="form-label">Registration Plate Number</label>
                <input
                  type="text"
                  required
                  className="form-control"
                  placeholder="e.g. KA-23-AB-1234"
                  value={formData.plate_number}
                  onChange={(e) => setFormData({ ...formData, plate_number: e.target.value })}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div className="form-group">
                  <label className="form-label">Seating Capacity</label>
                  <input
                    type="number"
                    required
                    min="1"
                    className="form-control"
                    value={formData.capacity}
                    onChange={(e) => setFormData({ ...formData, capacity: parseInt(e.target.value, 10) || 40 })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Status</label>
                  <select
                    className="form-control"
                    value={formData.status}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                  >
                    <option value="inactive">Inactive</option>
                    <option value="active">Active</option>
                    <option value="maintenance">Maintenance</option>
                  </select>
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" onClick={() => setIsBusModalOpen(false)} className="btn btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={submitting} className="btn btn-primary">
                {submitting ? 'Saving...' : editingBus ? 'Update Bus' : 'Save Bus'}
              </button>
            </div>
          </form>
        </Modal>

        {/* Assign Route & Driver Modal */}
        <Modal
          isOpen={isAssignModalOpen}
          onClose={() => setIsAssignModalOpen(false)}
          title={`Assign Route & Driver — ${selectedBusForAssign?.bus_number || ''}`}
        >
          <form onSubmit={handleSaveAssignment}>
            <div className="modal-body">
              <div className="form-group">
                <label className="form-label">Transit Route</label>
                <select
                  required
                  className="form-control"
                  value={assignData.route_id}
                  onChange={(e) => setAssignData({ ...assignData, route_id: e.target.value })}
                >
                  <option value="">-- Choose Route --</option>
                  {routes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.route_name} ({r.start_point} → {r.end_point})
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">Driver</label>
                {drivers.length > 0 ? (
                  <select
                    required
                    className="form-control"
                    value={assignData.driver_id}
                    onChange={(e) => setAssignData({ ...assignData, driver_id: e.target.value })}
                  >
                    <option value="">-- Choose Driver --</option>
                    {drivers.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.profile?.full_name || 'Driver'} ({d.license_number})
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    required
                    className="form-control"
                    placeholder="Paste Driver ID (from Drivers page)"
                    value={assignData.driver_id}
                    onChange={(e) => setAssignData({ ...assignData, driver_id: e.target.value })}
                  />
                )}
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" onClick={() => setIsAssignModalOpen(false)} className="btn btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={submitting} className="btn btn-primary">
                {submitting ? 'Assigning...' : 'Confirm Assignment'}
              </button>
            </div>
          </form>
        </Modal>

        {/* Delete Confirmation Modal */}
        <Modal
          isOpen={Boolean(busToDelete)}
          onClose={() => setBusToDelete(null)}
          title="Confirm Bus Deletion"
        >
          <div className="modal-body">
            <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              Are you sure you want to delete <strong style={{ color: 'var(--text-primary)' }}>{busToDelete?.bus_number}</strong> ({busToDelete?.plate_number})? This action cannot be undone.
            </p>
          </div>
          <div className="modal-footer">
            <button type="button" onClick={() => setBusToDelete(null)} className="btn btn-secondary">
              Cancel
            </button>
            <button type="button" onClick={handleConfirmDelete} disabled={submitting} className="btn btn-danger">
              {submitting ? 'Deleting...' : 'Delete Bus'}
            </button>
          </div>
        </Modal>
      </div>
    </AdminShell>
  );
}
