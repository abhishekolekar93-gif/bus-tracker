'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '../context/AuthContext';
import {
  Menu,
  Search,
  Bell,
  ChevronRight,
  Settings,
  LogOut,
  ChevronDown,
} from 'lucide-react';

const ROUTE_META = {
  '/': { title: 'Dashboard Overview', crumb: 'Overview' },
  '/live-fleet': { title: 'Live Fleet Tracking', crumb: 'Live Tracking' },
  '/buses': { title: 'Bus Management', crumb: 'Buses' },
  '/routes': { title: 'Route Management', crumb: 'Routes & Stops' },
  '/drivers': { title: 'Driver Management', crumb: 'Drivers' },
  '/students': { title: 'Student Management', crumb: 'Students' },
  '/notifications': { title: 'Notifications & Alerts', crumb: 'Notifications' },
  '/settings': { title: 'Portal Settings', crumb: 'Settings' },
};

const QUICK_JUMP = [
  { label: 'Live Fleet Map', path: '/live-fleet', keywords: 'live map gps track radar' },
  { label: 'Bus Management', path: '/buses', keywords: 'bus buses fleet vehicle assign' },
  { label: 'Route Management', path: '/routes', keywords: 'route routes stops corridor' },
  { label: 'Driver Management', path: '/drivers', keywords: 'driver drivers license' },
  { label: 'Student Management', path: '/students', keywords: 'student students csv approve' },
  { label: 'Notifications', path: '/notifications', keywords: 'notification alert alerts stale' },
  { label: 'Settings', path: '/settings', keywords: 'settings profile account' },
];

export const Navbar = ({ onOpenMobile }) => {
  const { profile, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const [searchQuery, setSearchQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);

  const meta = ROUTE_META[pathname] || { title: 'Fleet Portal', crumb: 'Workspace' };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    const q = searchQuery.trim().toLowerCase();
    if (!q) return;
    const match = QUICK_JUMP.find(
      (item) =>
        item.label.toLowerCase().includes(q) || item.keywords.includes(q)
    );
    if (match) {
      setSearchQuery('');
      router.push(match.path);
    }
  };

  return (
    <header
      style={{
        height: 'var(--navbar-height)',
        backgroundColor: 'var(--bg-sidebar)',
        borderBottom: '1px solid var(--border-color)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 1.5rem',
        position: 'sticky',
        top: 0,
        zIndex: 40,
        gap: '1rem',
      }}
    >
      {/* Left: Mobile Trigger + Title + Breadcrumbs */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', minWidth: 0 }}>
        <button
          type="button"
          onClick={onOpenMobile}
          className="mobile-menu-btn btn btn-secondary btn-icon"
          aria-label="Open navigation menu"
        >
          <Menu size={18} />
        </button>

        <div style={{ minWidth: 0 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.35rem',
              fontSize: '0.72rem',
              color: 'var(--text-secondary)',
            }}
          >
            <span>CampusBus</span>
            <ChevronRight size={12} />
            <span style={{ color: 'var(--primary)', fontWeight: 600 }}>
              {meta.crumb}
            </span>
          </div>
          <div
            style={{
              fontSize: '0.98rem',
              fontWeight: 700,
              color: 'var(--text-primary)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {meta.title}
          </div>
        </div>
      </div>

      {/* Right: Search + Notifications + Profile Menu */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
        <form
          onSubmit={handleSearchSubmit}
          style={{ position: 'relative', display: 'flex', alignItems: 'center' }}
        >
          <Search
            size={15}
            color="var(--text-secondary)"
            style={{ position: 'absolute', left: '0.7rem', pointerEvents: 'none' }}
          />
          <input
            type="text"
            className="form-control"
            placeholder="Jump to page..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{
              width: '185px',
              paddingLeft: '2.1rem',
              paddingTop: '0.42rem',
              paddingBottom: '0.42rem',
              fontSize: '0.8rem',
              backgroundColor: 'var(--bg-card)',
            }}
          />
        </form>

        <Link
          href="/notifications"
          className="btn btn-secondary btn-icon"
          title="Notifications"
          style={{ width: '36px', height: '36px' }}
        >
          <Bell size={16} />
        </Link>

        {/* Admin Profile Dropdown */}
        <div style={{ position: 'relative' }}>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            className="btn btn-secondary btn-sm"
            style={{
              padding: '0.35rem 0.6rem 0.35rem 0.4rem',
              gap: '0.5rem',
            }}
          >
            <span
              style={{
                width: '26px',
                height: '26px',
                borderRadius: '50%',
                backgroundColor: 'var(--primary)',
                color: '#FFFFFF',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '0.75rem',
                fontWeight: 700,
              }}
            >
              {profile?.full_name?.charAt(0)?.toUpperCase() || 'A'}
            </span>
            <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>
              {profile?.full_name?.split(' ')[0] || 'Admin'}
            </span>
            <ChevronDown size={14} color="var(--text-secondary)" />
          </button>

          {menuOpen && (
            <div
              style={{
                position: 'absolute',
                right: 0,
                top: 'calc(100% + 8px)',
                width: '210px',
                backgroundColor: 'var(--bg-card)',
                border: '1px solid var(--border-color)',
                borderRadius: '10px',
                padding: '0.45rem',
                boxShadow: '0 12px 32px rgba(0, 0, 0, 0.45)',
                zIndex: 60,
              }}
            >
              <div
                style={{
                  padding: '0.5rem 0.65rem',
                  borderBottom: '1px solid var(--border-color)',
                  marginBottom: '0.35rem',
                }}
              >
                <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                  {profile?.full_name || 'Administrator'}
                </div>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                  {profile?.email || 'admin@college.edu'}
                </div>
              </div>

              <Link
                href="/settings"
                onClick={() => setMenuOpen(false)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.55rem',
                  padding: '0.5rem 0.65rem',
                  borderRadius: '6px',
                  textDecoration: 'none',
                  color: 'var(--text-primary)',
                  fontSize: '0.8rem',
                }}
              >
                <Settings size={14} color="var(--text-secondary)" />
                <span>Settings</span>
              </Link>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  logout();
                }}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.55rem',
                  padding: '0.5rem 0.65rem',
                  borderRadius: '6px',
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--danger)',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <LogOut size={14} />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
