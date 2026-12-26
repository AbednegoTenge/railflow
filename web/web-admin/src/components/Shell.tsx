import { BarChart3, CalendarClock, LogOut, Mail, Network, Ticket, Users } from 'lucide-react';
import * as React from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { Logo } from '@/components/Logo';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';

const nav = [
  { to: '/', label: 'Overview', icon: BarChart3 },
  { to: '/timetable', label: 'Timetable', icon: CalendarClock },
  { to: '/bookings', label: 'Bookings', icon: Ticket },
  { to: '/network', label: 'Network', icon: Network },
  { to: '/users', label: 'Users', icon: Users },
  { to: '/emails', label: 'Emails', icon: Mail },
];

export function Shell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  React.useEffect(() => {
    if (user?.role !== 'ADMIN') navigate(`/login?next=${encodeURIComponent(location.pathname)}`, { replace: true });
  }, [user, location.pathname, navigate]);
  if (user?.role !== 'ADMIN') return null;

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-brand-900 px-3 py-5 text-brand-100 md:flex">
        <div className="px-2">
          <Logo light suffix="Admin" />
        </div>
        <nav className="mt-8 flex-1 space-y-1">
          {nav.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.to === '/'}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition hover:bg-white/10 hover:text-white',
                  isActive && 'bg-white/10 text-white',
                )
              }
            >
              <n.icon className="h-4 w-4" /> {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-white/10 px-2 pt-4">
          <div className="text-sm font-medium text-white">{user.fullName}</div>
          <div className="truncate text-xs text-brand-200">{user.email}</div>
          <button
            type="button"
            onClick={() => logout().then(() => navigate('/login'))}
            className="mt-3 flex items-center gap-2 text-sm text-brand-200 hover:text-white"
          >
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <nav className="flex gap-1 overflow-x-auto bg-brand-900 px-3 py-2 md:hidden">
          {nav.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.to === '/'}
              className={({ isActive }) =>
                cn('whitespace-nowrap rounded-lg px-3 py-1.5 text-sm text-brand-100', isActive && 'bg-white/10 text-white')
              }
            >
              {n.label}
            </NavLink>
          ))}
        </nav>
        <main className="mx-auto max-w-7xl px-4 py-8 sm:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}
