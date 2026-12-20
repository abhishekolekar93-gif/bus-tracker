'use client';

import React, { useEffect, useState, useCallback } from 'react';
import api from '../../lib/api';
import { AdminShell } from '../../components/AdminShell';
import { Modal } from '../../components/Modal';
import {
  Plus,
  Upload,
  Search,
  CheckCircle2,
  XCircle,
  Ban,
  Trash2,
  RefreshCw,
  AlertTriangle,
  GraduationCap,
} from 'lucide-react';

function parseCsvStudents(csvText) {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const firstCells = lines[0].split(',').map((c) => c.trim().toLowerCase());
  const hasHeader =
    firstCells.includes('student_id') ||
    firstCells.includes('official_email') ||
    firstCells.includes('email');

  const dataLines = hasHeader ? lines.slice(1) : lines;
  return dataLines.map((line) => {
    const parts = line.split(',').map((p) => p.trim().replace(/^["']|["']$/g, ''));
    return {
      student_id: parts[0] || '',
      full_name: parts[1] || '',
      official_email: parts[2] || '',
      status: parts[3] || 'approved',
    };
  });
}

export default function StudentsPage() {
  const [students, setStudents] = useState([]);
  const [allowedDomain, setAllowedDomain] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [toast, setToast] = useState(null);

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isCsvModalOpen, setIsCsvModalOpen] = useState(false);
  const [studentToDelete, setStudentToDelete] = useState(null);

  const [formData, setFormData] = useState({
    student_id: '',
    full_name: '',
    official_email: '',
    password: '',
    status: 'approved',
  });

  const [csvText, setCsvText] = useState('');

  const showToast = (type, text) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4500);
  };

  const loadStudents = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.get('/students');
      setStudents(res.data?.data || []);
      setAllowedDomain(res.data?.allowed_domain || '');
    } catch (err) {
      showToast(
        'error',
        err.response?.data?.message || err.message || 'Failed to load students.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStudents();
  }, [loadStudents]);

  const handleAddStudent = async (e) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const res = await api.post('/students', formData);
      if (res.data?.invitation_sent === false) {
        showToast(
          'error',
          res.data?.message ||
            `${formData.full_name} was added, but the password setup invitation email failed.`
        );
      } else {
        showToast(
          'success',
          res.data?.message || `${formData.full_name} added successfully.`
        );
      }
      setIsAddModalOpen(false);
      setFormData({ student_id: '', full_name: '', official_email: '', password: '', status: 'approved' });
      await loadStudents();
    } catch (err) {
      showToast(
        'error',
        err.response?.data?.message || err.message || 'Failed to add student.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCsvFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      setCsvText(String(ev.target?.result || ''));
    };
    reader.readAsText(file);
  };

  const handleImportCsv = async (e) => {
    e.preventDefault();
    const parsed = parseCsvStudents(csvText);
    if (parsed.length === 0) {
      showToast('error', 'No valid CSV rows found.');
      return;
    }

    try {
      setSubmitting(true);
      const res = await api.post('/students/import', { students: parsed });
      showToast('success', res.data?.message || 'CSV import completed.');
      setIsCsvModalOpen(false);
      setCsvText('');
      await loadStudents();
    } catch (err) {
      showToast('error', err.response?.data?.message || 'CSV import failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateStatus = async (student, status) => {
    try {
      await api.patch(`/students/${student.id}/status`, { status });
      showToast('success', `${student.full_name} marked as ${status}.`);
      await loadStudents();
    } catch (err) {
      showToast('error', err.response?.data?.message || 'Failed to update status.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!studentToDelete) return;
    try {
      setSubmitting(true);
      await api.delete(`/students/${studentToDelete.id}`);
      showToast('success', `${studentToDelete.full_name} removed.`);
      setStudentToDelete(null);
      await loadStudents();
    } catch (err) {
      showToast('error', err.response?.data?.message || 'Failed to delete student.');
    } finally {
      setSubmitting(false);
    }
  };

  const filteredStudents = students.filter((s) => {
    const q = searchTerm.toLowerCase();
    const matchesSearch =
      s.full_name?.toLowerCase().includes(q) ||
      s.student_id?.toLowerCase().includes(q) ||
      s.official_email?.toLowerCase().includes(q);
    const matchesStatus = statusFilter === 'all' ? true : s.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const statusBadgeClass = (status) => {
    if (status === 'approved') return 'badge-active';
    if (status === 'pending') return 'badge-maintenance';
    if (status === 'rejected' || status === 'disabled') return 'badge-danger';
    return 'badge-inactive';
  };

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
            <h1>Student Management</h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginTop: '0.2rem' }}>
              Register &amp; approve official college students
              {allowedDomain ? ` (Allowed domain: @${allowedDomain})` : ' (Configure ALLOWED_COLLEGE_DOMAIN in backend/.env)'}
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
            <button type="button" onClick={loadStudents} disabled={loading} className="btn btn-secondary btn-sm">
              <RefreshCw size={14} />
              <span>Refresh</span>
            </button>
            <button type="button" onClick={() => setIsCsvModalOpen(true)} className="btn btn-secondary btn-sm">
              <Upload size={14} />
              <span>Import CSV</span>
            </button>
            <button type="button" onClick={() => setIsAddModalOpen(true)} className="btn btn-primary btn-sm">
              <Plus size={15} />
              <span>Add Student</span>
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
          <div style={{ position: 'relative', width: '340px', maxWidth: '100%' }}>
            <Search
              size={15}
              color="var(--text-secondary)"
              style={{ position: 'absolute', left: '0.8rem', top: '50%', transform: 'translateY(-50%)' }}
            />
            <input
              type="text"
              placeholder="Search name, student ID, or college email..."
              className="form-control"
              style={{ paddingLeft: '2.3rem' }}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
            {['all', 'approved', 'pending', 'rejected', 'disabled'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`btn btn-sm ${statusFilter === st ? 'btn-primary' : 'btn-secondary'}`}
                style={{ textTransform: 'capitalize' }}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {/* Students Table */}
        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Student</th>
                <th>Official College Email</th>
                <th>Registration Status</th>
                <th>Google Auth</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                [1, 2, 3].map((i) => (
                  <tr key={i}>
                    <td><div className="skeleton" style={{ height: '22px', width: '150px' }} /></td>
                    <td><div className="skeleton" style={{ height: '22px', width: '190px' }} /></td>
                    <td><div className="skeleton" style={{ height: '22px', width: '90px', borderRadius: '999px' }} /></td>
                    <td><div className="skeleton" style={{ height: '22px', width: '100px' }} /></td>
                    <td><div className="skeleton" style={{ height: '28px', width: '160px', marginLeft: 'auto' }} /></td>
                  </tr>
                ))
              ) : filteredStudents.length === 0 ? (
                <tr>
                  <td colSpan="5" style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-secondary)' }}>
                    No students found. Add a student or import a CSV file to get started.
                  </td>
                </tr>
              ) : (
                filteredStudents.map((s) => (
                  <tr key={s.id}>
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
                          <GraduationCap size={16} />
                        </div>
                        <div>
                          <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{s.full_name}</div>
                          <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>ID: {s.student_id}</div>
                        </div>
                      </div>
                    </td>

                    <td style={{ fontSize: '0.84rem', color: 'var(--text-primary)' }}>
                      {s.official_email}
                    </td>

                    <td>
                      <span className={`badge ${statusBadgeClass(s.status)}`}>
                        <span className="badge-dot" />
                        <span style={{ textTransform: 'capitalize' }}>{s.status}</span>
                      </span>
                    </td>

                    <td>
                      <span style={{ fontSize: '0.78rem', color: s.auth_user_id ? '#22C55E' : 'var(--text-secondary)', fontWeight: 600 }}>
                        {s.auth_user_id ? 'Google Linked' : 'Not Signed In'}
                      </span>
                    </td>

                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: '0.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        {s.status !== 'approved' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateStatus(s, 'approved')}
                            className="btn btn-secondary btn-sm"
                            title="Approve Student"
                          >
                            <CheckCircle2 size={13} color="#22C55E" />
                            <span>Approve</span>
                          </button>
                        )}
                        {s.status !== 'rejected' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateStatus(s, 'rejected')}
                            className="btn btn-secondary btn-sm"
                            title="Reject Student"
                          >
                            <XCircle size={13} color="#F59E0B" />
                            <span>Reject</span>
                          </button>
                        )}
                        {s.status !== 'disabled' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateStatus(s, 'disabled')}
                            className="btn btn-secondary btn-sm"
                            title="Disable Access"
                          >
                            <Ban size={13} color="#EF4444" />
                            <span>Disable</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setStudentToDelete(s)}
                          className="btn btn-danger btn-sm btn-icon"
                          title="Delete Student"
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

        {/* Add Student Modal */}
        <Modal isOpen={isAddModalOpen} onClose={() => setIsAddModalOpen(false)} title="Add College Student">
          <form onSubmit={handleAddStudent}>
            <div className="modal-body">
              <div className="form-group">
                <label className="form-label">Student ID / USN</label>
                <input
                  type="text"
                  required
                  className="form-control"
                  placeholder="e.g. 2KA21CS001"
                  value={formData.student_id}
                  onChange={(e) => setFormData({ ...formData, student_id: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Full Name</label>
                <input
                  type="text"
                  required
                  className="form-control"
                  placeholder="e.g. Ananya Patil"
                  value={formData.full_name}
                  onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Official College Email</label>
                <input
                  type="email"
                  required
                  className="form-control"
                  placeholder={allowedDomain ? `student@${allowedDomain}` : 'student@college-domain.edu'}
                  value={formData.official_email}
                  onChange={(e) => setFormData({ ...formData, official_email: e.target.value })}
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
              <div className="form-group">
                <label className="form-label">Initial Approval Status</label>
                <select
                  className="form-control"
                  value={formData.status}
                  onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                >
                  <option value="approved">Approved</option>
                  <option value="pending">Pending</option>
                </select>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" onClick={() => setIsAddModalOpen(false)} className="btn btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={submitting} className="btn btn-primary">
                {submitting ? 'Saving...' : 'Save Student'}
              </button>
            </div>
          </form>
        </Modal>

        {/* CSV Import Modal */}
        <Modal isOpen={isCsvModalOpen} onClose={() => setIsCsvModalOpen(false)} title="Import Students from CSV">
          <form onSubmit={handleImportCsv}>
            <div className="modal-body">
              <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.85rem' }}>
                CSV columns: <code>student_id,full_name,official_email,status</code> (status is optional, defaults to <code>approved</code>).
              </p>
              <div className="form-group">
                <label className="form-label">Upload .CSV File</label>
                <input type="file" accept=".csv,text/csv" className="form-control" onChange={handleCsvFileChange} />
              </div>
              <div className="form-group">
                <label className="form-label">Or Paste CSV Rows</label>
                <textarea
                  rows={6}
                  required
                  className="form-control"
                  placeholder={'student_id,full_name,official_email,status\n2KA21CS001,Ananya Patil,ananya@your-college.edu,approved'}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" onClick={() => setIsCsvModalOpen(false)} className="btn btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={submitting} className="btn btn-primary">
                {submitting ? 'Importing...' : 'Import Students'}
              </button>
            </div>
          </form>
        </Modal>

        {/* Delete Confirmation Modal */}
        <Modal isOpen={Boolean(studentToDelete)} onClose={() => setStudentToDelete(null)} title="Confirm Student Removal">
          <div className="modal-body">
            <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              Remove <strong style={{ color: 'var(--text-primary)' }}>{studentToDelete?.full_name}</strong> ({studentToDelete?.official_email}) from registered students?
            </p>
          </div>
          <div className="modal-footer">
            <button type="button" onClick={() => setStudentToDelete(null)} className="btn btn-secondary">
              Cancel
            </button>
            <button type="button" onClick={handleConfirmDelete} disabled={submitting} className="btn btn-danger">
              {submitting ? 'Removing...' : 'Delete Student'}
            </button>
          </div>
        </Modal>
      </div>
    </AdminShell>
  );
}
