/**
 * Layout props:
 * - children: React.ReactNode
 * - title?: string (optional topbar page label)
 *
 * Role-aware sidebar navigation + responsive mobile drawer + topbar with
 * notifications dropdown, live WebSocket indicator, and logout/role switch.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  MapPin,
  Navigation,
  Calculator,
  History,
  MessageSquareWarning,
  QrCode,
  ShieldCheck,
  Users,
  FileBadge2,
  IndianRupee,
  ClipboardCheck,
  AlertOctagon,
  BarChart3,
  Settings,
  Bell,
  Menu,
  X,
  LogOut,
  LogIn,
  Wifi,
  WifiOff,
  Home,
  Car,
  Scale,
  Gavel,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useLiveEvents } from '../lib/ws';
import { api } from '../lib/api';
import { cn, formatTimeAgo, ROLE_LABELS } from '../lib/format';

export function BrandLogo({ compact = false, light = false }) {
  return (
    <div className="flex items-center gap-2.5">
      <div
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-orange-300/80 shadow-sm"
        style={{
          background: 'linear-gradient(145deg, #fff2e0 0%, #ffd8ad 100%)',
        }}
        aria-label="nammaAuto logo"
      >
        {/* Sleek geometric front-facing auto-rickshaw icon (yellow canopy + green body) */}
        <svg
          viewBox="0 0 32 32"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="h-[26px] w-[26px]"
          aria-hidden="true"
        >
          {/* Side mirrors */}
          <path d="M5.5 14H8.2M23.8 14H26.5" stroke="#0F2942" strokeWidth="1.9" strokeLinecap="round" />
          <circle cx="4.8" cy="14" r="1.2" fill="#0F2942" />
          <circle cx="27.2" cy="14" r="1.2" fill="#0F2942" />

          {/* Yellow Top Canopy */}
          <path
            d="M8.5 15.5V10.8C8.5 7.6 11.4 5.2 16 5.2C20.6 5.2 23.5 7.6 23.5 10.8V15.5H8.5Z"
            fill="#FACC15"
            stroke="#0F2942"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          {/* Windshield glass */}
          <path
            d="M10.8 14.5V11.2C10.8 9.4 12.6 8.2 16 8.2C19.4 8.2 21.2 9.4 21.2 11.2V14.5H10.8Z"
            fill="#E0F2FE"
            stroke="#0F2942"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          {/* Wiper accent */}
          <path d="M16 14.2L18.4 10.8" stroke="#0F2942" strokeWidth="1.2" strokeLinecap="round" opacity="0.65" />

          {/* Green Lower Body & Fenders */}
          <path
            d="M7 17.8C7 16.4 8.1 15.5 9.5 15.5H22.5C23.9 15.5 25 16.4 25 17.8V21.5C25 22.9 23.9 24 22.5 24H9.5C8.1 24 7 22.9 7 21.5V17.8Z"
            fill="#16A34A"
            stroke="#0F2942"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          {/* Center nose headlight */}
          <circle cx="16" cy="19.8" r="2.3" fill="#FEF08A" stroke="#0F2942" strokeWidth="1.4" />
          {/* Left & right turn indicators */}
          <circle cx="10.4" cy="19.8" r="1" fill="#FDE047" />
          <circle cx="21.6" cy="19.8" r="1" fill="#FDE047" />

          {/* Wheels */}
          <rect x="8.2" y="23.8" width="3.8" height="3.8" rx="1.6" fill="#0F2942" />
          <rect x="20" y="23.8" width="3.8" height="3.8" rx="1.6" fill="#0F2942" />
          <rect x="14.2" y="24" width="3.6" height="4.4" rx="1.7" fill="#0F2942" />
        </svg>
      </div>
      {!compact && (
        <div className="min-w-0 leading-tight">
          <p className={cn('text-sm font-extrabold tracking-tight', light ? 'text-white' : 'text-navy-900')}>
            nammaAuto
          </p>
          <p className={cn('text-[10px] font-semibold uppercase tracking-wider', light ? 'text-auto-300' : 'text-slate-500')}>
            Shivamogga
          </p>
        </div>
      )}
    </div>
  );
}

const NAV_BY_ROLE = {
  public: [
    { label: 'Portal Home', to: '/', icon: Home, end: true },
    { label: 'Verify Auto QR', to: '/verify', icon: QrCode },
    { label: 'Fare Calculator', to: '/fare-calculator', icon: Calculator },
    { label: 'Auto Stands Map', to: '/stands', icon: MapPin },
    { label: 'Report Grievance', to: '/grievances', icon: MessageSquareWarning },
  ],
  passenger: [
    { label: 'Dashboard', to: '/passenger', icon: LayoutDashboard, end: true },
    { label: 'Book Prepaid Auto', to: '/book', icon: Navigation },
    { label: 'Auto Stands Map', to: '/stands', icon: MapPin },
    { label: 'Fare Calculator', to: '/fare-calculator', icon: Calculator },
    { label: 'My Trips & Receipts', to: '/trips', icon: History },
    { label: 'Verify Auto QR', to: '/verify', icon: QrCode },
    { label: 'Grievances / Safety', to: '/grievances', icon: MessageSquareWarning },
  ],
  driver: [
    { label: 'Driver Dashboard', to: '/driver', icon: LayoutDashboard, end: true },
    { label: 'My Trips & Earnings', to: '/driver/trips', icon: History },
    { label: 'My QR ID & Sticker', to: '/driver/qr', icon: QrCode },
    { label: 'e-Challan Portal', to: '/challans', icon: Gavel },
    { label: 'Auto Stands Map', to: '/stands', icon: MapPin },
    { label: 'Fare Chart', to: '/fare-calculator', icon: Calculator },
    { label: 'Verify QR', to: '/verify', icon: ShieldCheck },
  ],
  police: [
    { label: 'Command Center', to: '/police', icon: LayoutDashboard, end: true },
    { label: 'Live Tracking', to: '/police/live-tracking', icon: Navigation },
    { label: 'Registrations', to: '/police/registrations', icon: Users },
    { label: 'Permits & Vehicles', to: '/police/permits', icon: FileBadge2 },
    { label: 'Fare Management', to: '/police/fares', icon: IndianRupee },
    { label: 'Inspections', to: '/police/inspections', icon: ClipboardCheck },
    { label: 'Violations', to: '/police/violations', icon: AlertOctagon },
    { label: 'e-Challan Review', to: '/police/challans', icon: Gavel },
    { label: 'Legal & Audit', to: '/police/challan-compliance', icon: Scale },
    { label: 'Grievances Queue', to: '/police/grievances', icon: MessageSquareWarning },
    { label: 'Reports & Exports', to: '/police/reports', icon: BarChart3 },
    { label: 'QR Verification', to: '/verify', icon: QrCode },
  ],
  admin: [
    { label: 'Command Center', to: '/police', icon: LayoutDashboard, end: true },
    { label: 'Live Tracking', to: '/police/live-tracking', icon: Navigation },
    { label: 'Registrations', to: '/police/registrations', icon: Users },
    { label: 'Permits & Vehicles', to: '/police/permits', icon: FileBadge2 },
    { label: 'Fare Management', to: '/police/fares', icon: IndianRupee },
    { label: 'Inspections', to: '/police/inspections', icon: ClipboardCheck },
    { label: 'Violations', to: '/police/violations', icon: AlertOctagon },
    { label: 'e-Challan Review', to: '/police/challans', icon: Gavel },
    { label: 'Legal & Audit', to: '/police/challan-compliance', icon: Scale },
    { label: 'Grievances Queue', to: '/police/grievances', icon: MessageSquareWarning },
    { label: 'Reports & Exports', to: '/police/reports', icon: BarChart3 },
    { label: 'System Admin', to: '/admin', icon: Settings },
    { label: 'QR Verification', to: '/verify', icon: QrCode },
  ],
};

export default function Layout({ children, title }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);

  const navItems = NAV_BY_ROLE[user?.role || 'public'] || NAV_BY_ROLE.public;

  const loadNotifications = useCallback(async () => {
    if (!user) {
      setNotifications([]);
      return;
    }
    try {
      const data = await api.get('/api/notifications');
      const items = Array.isArray(data) ? data : data?.items || data?.notifications || [];
      setNotifications(items);
    } catch {
      // silent
    }
  }, [user]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  const { connected } = useLiveEvents(
    useCallback(
      (evt) => {
        if (!user) return;
        if (
          evt?.type === 'notification' ||
          evt?.type === 'booking_created' ||
          evt?.type === 'grievance_created' ||
          evt?.type === 'trip_updated'
        ) {
          loadNotifications();
        }
      },
      [user, loadNotifications]
    ),
    Boolean(user)
  );

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const markRead = async (id) => {
    try {
      await api.post(`/api/notifications/${id}/read`);
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: 1 } : n)));
    } catch {
      // ignore
    }
  };

  const markAllRead = async () => {
    try {
      await api.post('/api/notifications/read-all');
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
    } catch {
      // ignore
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const renderNavLinks = (onClickItem) => (
    <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
      <p className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-400">
        {user ? ROLE_LABELS[user.role] || user.role : 'Public Services'}
      </p>
      {navItems.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={onClickItem}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-150',
                isActive
                  ? 'bg-gradient-to-r from-amber-400 to-amber-500 text-navy-950 font-bold shadow-[0_3px_0_#b45309,0_8px_18px_-4px_rgba(245,158,11,0.55),inset_0_1px_0_rgba(255,255,255,0.65)]'
                  : 'text-slate-200 hover:bg-white/10 hover:text-white hover:translate-x-0.5'
              )
            }
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="truncate">{item.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-transparent">
      {/* Desktop Sidebar */}
      <aside
        className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 text-white no-print"
        style={{
          background:
            'radial-gradient(circle at 12% 4%, rgba(245,158,11,0.12) 0%, transparent 32%), linear-gradient(180deg, #123354 0%, #0f2942 42%, #081827 100%)',
          boxShadow: 'inset -1px 0 0 rgba(255,255,255,0.08), 8px 0 28px -12px rgba(9,26,43,0.45)',
        }}
      >
        <div className="flex h-16 items-center justify-between border-b border-white/10 px-4">
          <Link to="/" className="hover:opacity-90 transition">
            <BrandLogo light />
          </Link>
        </div>

        {renderNavLinks()}

        {/* Sidebar Footer */}
        <div className="border-t border-white/10 p-3 space-y-2">
          {user ? (
            <>
              <div className="rounded-xl bg-white/10 px-3 py-2.5">
                <p className="truncate text-xs font-bold text-white">{user.full_name}</p>
                <p className="truncate text-[11px] text-auto-300">{ROLE_LABELS[user.role] || user.role}</p>
              </div>
              <div className="flex gap-2">
                <Link
                  to="/"
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-2 text-xs font-semibold text-white hover:bg-white/20 transition"
                >
                  <Home className="h-3.5 w-3.5" />
                  Home
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-red-500/20 px-2.5 py-2 text-xs font-semibold text-red-200 hover:bg-red-500/30 transition"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </button>
              </div>
            </>
          ) : (
            <Link to="/login" className="btn-amber w-full">
              <LogIn className="h-4 w-4" />
              Sign In / Demo Login
            </Link>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-[1000] lg:hidden no-print">
          <div
            className="absolute inset-0 bg-navy-950/60 backdrop-blur-[1px]"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col bg-navy-900 text-white shadow-2xl">
            <div className="flex h-16 items-center justify-between border-b border-white/10 px-4">
              <Link to="/" onClick={() => setSidebarOpen(false)}>
                <BrandLogo light />
              </Link>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
                aria-label="Close navigation"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderNavLinks(() => setSidebarOpen(false))}
            <div className="border-t border-white/10 p-3">
              {user ? (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="btn-danger w-full"
                >
                  <LogOut className="h-4 w-4" />
                  Sign Out ({user.full_name})
                </button>
              ) : (
                <Link
                  to="/login"
                  onClick={() => setSidebarOpen(false)}
                  className="btn-amber w-full"
                >
                  <LogIn className="h-4 w-4" />
                  Sign In / Demo
                </Link>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col lg:pl-64 min-w-0">
        {/* Topbar */}
        <header className="glass-surface sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-white/70 px-4 sm:px-6 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-xl border border-slate-200 p-2 text-slate-700 hover:bg-slate-100 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="truncate text-sm sm:text-base font-bold text-navy-900">
                {title || 'NammaAuto Shivamogga'}
              </p>
              <p className="hidden sm:block truncate text-[11px] text-slate-500">
                Shivamogga Traffic Police • Prepaid Auto &amp; Passenger Safety Portal
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Live WS Indicator */}
            {user && (
              <span
                className={cn(
                  'hidden sm:inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold',
                  connected
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-slate-200 bg-slate-100 text-slate-500'
                )}
                title={connected ? 'Connected to live updates' : 'Reconnecting live updates'}
              >
                {connected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
                {connected ? 'Live' : 'Offline'}
              </span>
            )}

            {/* Quick Verify */}
            <Link
              to="/verify"
              className="hidden md:inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-navy-900 hover:bg-slate-100 transition"
            >
              <QrCode className="h-3.5 w-3.5 text-auto-600" />
              Verify QR
            </Link>

            {/* Notifications Bell */}
            {user && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((prev) => !prev)}
                  className="relative rounded-xl border border-slate-200 p-2 text-slate-700 hover:bg-slate-100 transition"
                  aria-label="Notifications"
                >
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setNotifOpen(false)}
                    />
                    <div className="modal-pop-3d absolute right-0 z-50 mt-2 w-80 max-w-[90vw] overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_24px_48px_-12px_rgba(15,41,66,0.3)]">
                      <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-4 py-2.5">
                        <span className="text-xs font-bold text-slate-800">Notifications</span>
                        {unreadCount > 0 && (
                          <button
                            type="button"
                            onClick={markAllRead}
                            className="text-[11px] font-semibold text-navy-700 hover:underline"
                          >
                            Mark all read
                          </button>
                        )}
                      </div>
                      <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                        {notifications.length === 0 ? (
                          <p className="px-4 py-6 text-center text-xs text-slate-500">
                            No notifications yet.
                          </p>
                        ) : (
                          notifications.slice(0, 12).map((n) => (
                            <button
                              key={n.id}
                              type="button"
                              onClick={() => markRead(n.id)}
                              className={cn(
                                'w-full px-4 py-3 text-left transition hover:bg-slate-50',
                                !n.is_read && 'bg-amber-50/50'
                              )}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <p className="text-xs font-semibold text-slate-900">{n.title}</p>
                                {!n.is_read && (
                                  <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-auto-500" />
                                )}
                              </div>
                              {n.message && (
                                <p className="mt-0.5 text-[11px] text-slate-600 line-clamp-2">
                                  {n.message}
                                </p>
                              )}
                              <p className="mt-1 text-[10px] text-slate-400">
                                {formatTimeAgo(n.created_at)}
                              </p>
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Switch Role / Login shortcut */}
            {user ? (
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition"
                title="Sign out or switch demo account"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Switch / Out</span>
              </button>
            ) : (
              <Link to="/login" className="btn-primary py-1.5 px-3 text-xs">
                <LogIn className="h-3.5 w-3.5" />
                Sign In
              </Link>
            )}
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>

        {/* Subtle Footer */}
        <footer className="glass-surface border-t border-slate-200/70 px-4 py-3 text-center text-[11px] text-slate-500 no-print">
          NammaAuto Shivamogga — Sample demo portal for Shivamogga Traffic Police (Hackathon Prototype • Fictional KA-14 sample data)
        </footer>
      </div>
    </div>
  );
}
