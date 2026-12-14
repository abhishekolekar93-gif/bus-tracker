'use client';

import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import api from '../../lib/api';
import { AdminShell } from '../../components/AdminShell';
import {
  User,
  Lock,
  Server,
  CheckCircle2,
  AlertTriangle,
  LogOut,
  Shield,
} from 'lucide-react';

export default function SettingsPage() {
  const { user, profile, logout } = useAuth();

  const [fullName, setFullName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  const [apiHealth, setApiHealth] = useState({ checked: false, online: false, service: '' });
  const [toast, setToast] = useState(null);

  useEffect(() => {
    if (profile) {
      setFullName(profile.full_name || '');
      setPhoneNumber(profile.phone_number || '');
    }
  }, [profile]);

  useEffect(() => {
    api
      .get('/health')
      .then((res) => {
        setApiHealth({
          checked: true,
          online: res.data?.status === 'online',
          service: res.data?.service || 'Backend API',
        });
      })
      .catch(() => {
        setApiHealth({ checked: true, online: false, service: 'Backend API unreachable' });
      });
  }, []);

  const showToast = (type, text) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!user?.id) return;
    try {
      setSavingProfile(true);
      const { error } = await supabase
        .from('profiles')
        .update({
          full_name: fullName.trim(),
          phone_number: phoneNumber.trim() || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', user.id);

      if (error) throw error;
      showToast('success', 'Admin profile updated.');
    } catch (err) {
      showToast('error', err.message || 'Failed to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      showToast('error', 'Password must be at least 6 characters.');
      return;
    }
    try {
      setSavingPassword(true);
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setNewPassword('');
      showToast('success', 'Password updated successfully.');
    } catch (err) {
      showToast('error', err.message || 'Failed to update password.');
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <AdminShell>
      <div className="page-body">
        <div style={{ marginBottom: '1.5rem' }}>
          <h1>Portal Settings</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginTop: '0.2rem' }}>
            Manage your administrator profile, account security, and backend connection status.
          </p>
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

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.25rem' }}>
          {/* Admin Profile Form */}
          <div className="card">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem' }}>
              <User size={17} color="#3B82F6" />
              <h3>Administrator Profile</h3>
            </div>

            <form onSubmit={handleSaveProfile}>
              <div className="form-group">
                <label className="form-label">Email Address</label>
                <input
                  type="email"
                  disabled
                  className="form-control"
                  value={profile?.email || user?.email || ''}
                  style={{ opacity: 0.7 }}
                />
              </div>

              <div className="form-group">
                <label className="form-label">Full Name</label>
                <input
                  type="text"
                  required
                  className="form-control"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label className="form-label">Phone Number</label>
                <input
                  type="tel"
                  className="form-control"
                  placeholder="+91 ..."
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                />
              </div>

              <button type="submit" disabled={savingProfile} className="btn btn-primary btn-sm">
                {savingProfile ? 'Saving...' : 'Save Profile'}
              </button>
            </form>
          </div>

          {/* Security & System Status */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div className="card">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem' }}>
                <Lock size={17} color="#F59E0B" />
                <h3>Security</h3>
              </div>

              <form onSubmit={handleChangePassword}>
                <div className="form-group">
                  <label className="form-label">New Password</label>
                  <input
                    type="password"
                    minLength={6}
                    required
                    className="form-control"
                    placeholder="Min. 6 characters"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                </div>
                <button type="submit" disabled={savingPassword} className="btn btn-secondary btn-sm">
                  {savingPassword ? 'Updating...' : 'Update Password'}
                </button>
              </form>
            </div>

            <div className="card">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.85rem' }}>
                <Server size={17} color="#22C55E" />
                <h3>System &amp; Session</h3>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', fontSize: '0.82rem', marginBottom: '1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Role</span>
                  <span style={{ color: 'var(--text-primary)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    <Shield size={13} color="#3B82F6" />
                    {profile?.role || 'admin'}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Backend API</span>
                  <span className={`badge ${apiHealth.online ? 'badge-active' : 'badge-danger'}`}>
                    <span className="badge-dot" />
                    {!apiHealth.checked ? 'Checking...' : apiHealth.online ? 'Online' : 'Offline'}
                  </span>
                </div>
              </div>

              <button type="button" onClick={logout} className="btn btn-danger btn-sm">
                <LogOut size={14} />
                <span>Sign Out of Admin Portal</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
