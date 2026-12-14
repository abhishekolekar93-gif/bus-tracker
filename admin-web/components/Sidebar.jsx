'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '../context/AuthContext';
import {
  LayoutDashboard,
  Radio,
  Bus,
  Route as RouteIcon,
  Users,
  Bell,
  Settings,
  LogOut,
  ChevronLeft,
  ChevronRight,
  X,
  GraduationCap,
} from 'lucide-react';

export const NAV_ITEMS = [
  { name: 'Dashboard', path: '/', icon: LayoutDashboard },
  { name: 'Live Tracking', path: '/live-fleet', icon: Radio, live: true },
  { name: 'Bus Management', path: '/buses', icon: Bus },
  { name: 'Route Management', path: '/routes', icon: RouteIcon },
  { name: 'Driver Management', path: '/drivers', icon: Users },
  { name: 'Students', path: '/students', icon: GraduationCap },
  { name: 'Notifications', path: '/notifications', icon: Bell },
  { name: 'Settings', path: '/settings', icon: Settings },
];

export const Sidebar = ({
  collapsed = false,
  onToggleCollapse,
  mobileOpen = false,
  onCloseMobile,
}) => {
  const pathname = usePathname();
  const { profile, logout } = useAuth();

  const width = collapsed ? 'var(--sidebar-collapsed-width)' : 'var(--sidebar-width)';

  return (
    <>
      {mobileOpen && (
        <div className="mobile-drawer-backdrop" onClick={onCloseMobile} />
      )}

      <aside
        className={`desktop-sidebar ${mobileOpen ? 'mobile-open' : ''}`}
        style={{
          width: mobileOpen ? 'var(--sidebar-width)' : width,
          backgroundColor: 'var(--bg-sidebar)',
          borderRight: '1px solid var(--border-color)',
          position: 'fixed',
          top: 0,
          bottom: 0,
          left: 0,
          flexDirection: 'column',
          zIndex: 50,
          transition: 'width 0.2s ease, transform 0.2s ease',
        }}
      >
        {/* Brand Header */}
        <div
          style={{
            height: 'var(--navbar-height)',
            padding: collapsed && !mobileOpen ? '0 0.85rem' : '0 1.25rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: collapsed && !mobileOpen ? 'center' : 'space-between',
            borderBottom: '1px solid var(--border-color)',
          }}
        >
          <Link
            href="/"
            onClick={onCloseMobile}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              textDecoration: 'none',
              minWidth: 0,
            }}
          >
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '10px',
                backgroundColor: 'var(--primary)',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Bus size={19} />
            </div>
            {(!collapsed || mobileOpen) && (
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontSize: '0.95rem',
                    fontWeight: 700,
                    color: 'var(--text-primary)',
                    letterSpacing: '-0.01em',
                    whiteSpace: 'nowrap',
                  }}
                >
                  CampusBus
                </div>
                <div
                  style={{
                    fontSize: '0.7rem',
                    color: 'var(--text-secondary)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  Fleet Command
                </div>
              </div>
            )}
          </Link>

          {/* Desktop Collapse Button */}
          {(!collapsed || mobileOpen) && (
            <button
              type="button"
              onClick={onToggleCollapse}
              className="desktop-collapse-btn"
              title="Collapse sidebar"
              style={{
                width: '28px',
                height: '28px',
                borderRadius: '6px',
                border: '1px solid var(--border-color)',
                backgroundColor: 'var(--bg-card)',
                color: 'var(--text-secondary)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <ChevronLeft size={15} />
            </button>
          )}

          {/* Mobile Close Button */}
          {mobileOpen && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="mobile-menu-btn"
              title="Close menu"
              style={{
                width: '28px',
                height: '28px',
                borderRadius: '6px',
                border: '1px solid var(--border-color)',
                backgroundColor: 'var(--bg-card)',
                color: 'var(--text-secondary)',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <X size={15} />
            </button>
          )}
        </div>

        {/* Expand button when collapsed */}
        {collapsed && !mobileOpen && (
          <div
            className="desktop-collapse-btn"
            style={{
              display: 'flex',
              justifyContent: 'center',
              paddingTop: '0.75rem',
            }}
          >
            <button
              type="button"
              onClick={onToggleCollapse}
              title="Expand sidebar"
              style={{
                width: '32px',
                height: '28px',
                borderRadius: '6px',
                border: '1px solid var(--border-color)',
                backgroundColor: 'var(--bg-card)',
                color: 'var(--text-secondary)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <ChevronRight size={15} />
            </button>
          </div>
        )}

        {/* Navigation Links */}
        <nav
          style={{
            flex: 1,
            padding: '1rem 0.75rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.3rem',
            overflowY: 'auto',
          }}
        >
          {(!collapsed || mobileOpen) && (
            <div
              style={{
                fontSize: '0.68rem',
                fontWeight: 600,
                color: '#64748B',
                textTransform: 'uppercase',
                letterSpacing: '0.07em',
                padding: '0 0.65rem 0.45rem',
              }}
            >
              Operations
            </div>
          )}

          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.path === '/'
                ? pathname === '/'
                : pathname.startsWith(item.path);

            return (
              <Link
                key={item.path}
                href={item.path}
                onClick={onCloseMobile}
                title={collapsed && !mobileOpen ? item.name : undefined}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent:
                    collapsed && !mobileOpen ? 'center' : 'space-between',
                  padding:
                    collapsed && !mobileOpen ? '0.7rem' : '0.65rem 0.8rem',
                  borderRadius: '8px',
                  textDecoration: 'none',
                  fontSize: '0.85rem',
                  fontWeight: isActive ? 600 : 500,
                  color: isActive ? '#FFFFFF' : 'var(--text-secondary)',
                  backgroundColor: isActive
                    ? 'rgba(59, 130, 246, 0.16)'
                    : 'transparent',
                  border: isActive
                    ? '1px solid rgba(59, 130, 246, 0.35)'
                    : '1px solid transparent',
                  transition: 'all 0.16s ease',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.7rem',
                    minWidth: 0,
                  }}
                >
                  <Icon
                    size={18}
                    color={isActive ? '#3B82F6' : 'var(--text-secondary)'}
                    style={{ flexShrink: 0 }}
                  />
                  {(!collapsed || mobileOpen) && (
                    <span style={{ whiteSpace: 'nowrap' }}>{item.name}</span>
                  )}
                </div>

                {item.live && (!collapsed || mobileOpen) && (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.3rem',
                      fontSize: '0.68rem',
                      fontWeight: 600,
                      color: 'var(--success)',
                      backgroundColor: 'var(--success-light)',
                      padding: '0.15rem 0.45rem',
                      borderRadius: '9999px',
                    }}
                  >
                    <span
                      style={{
                        width: '5px',
                        height: '5px',
                        borderRadius: '50%',
                        backgroundColor: 'var(--success)',
                      }}
                    />
                    LIVE
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Admin Profile & Logout Footer */}
        <div
          style={{
            padding: '0.85rem 0.75rem',
            borderTop: '1px solid var(--border-color)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.6rem',
          }}
        >
          {(!collapsed || mobileOpen) && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.65rem',
                padding: '0.5rem 0.6rem',
                borderRadius: '8px',
                backgroundColor: 'var(--bg-card)',
                border: '1px solid var(--border-color)',
              }}
            >
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '50%',
                  backgroundColor: 'var(--primary)',
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  flexShrink: 0,
                }}
              >
                {profile?.full_name?.charAt(0)?.toUpperCase() || 'A'}
              </div>
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    color: 'var(--text-primary)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {profile?.full_name || 'Administrator'}
                </div>
                <div
                  style={{
                    fontSize: '0.68rem',
                    color: 'var(--text-secondary)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {profile?.email || 'admin@college.edu'}
                </div>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={logout}
            title="Logout"
            className="btn btn-secondary btn-sm"
            style={{
              width: '100%',
              justifyContent: collapsed && !mobileOpen ? 'center' : 'flex-start',
              padding: collapsed && !mobileOpen ? '0.55rem' : '0.55rem 0.75rem',
            }}
          >
            <LogOut size={15} color="#EF4444" />
            {(!collapsed || mobileOpen) && <span>Sign Out</span>}
          </button>
        </div>
      </aside>
    </>
  );
};
