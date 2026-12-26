import { LogOut, Map as MapIcon, Menu, Ticket, X } from 'lucide-react';
import * as React from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { Logo } from '@/components/Logo';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';

const nav = [
  { to: '/track', label: 'Live trains', icon: MapIcon },
  { to: '/trips', label: 'My trips', icon: Ticket },
];

export function Shell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = React.useState(false);
  const onHome = location.pathname === '/';

  // biome-ignore lint/correctness/useExhaustiveDependencies: close the menu whenever the page changes
  React.useEffect(() => {
    setOpen(false);
  }, [location.pathname]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll to top whenever the page changes
  React.useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <div className="flex min-h-screen flex-col">
      <header
        className={cn(
          'sticky top-0 z-40 transition-colors',
          onHome ? 'bg-brand-800' : 'border-b border-slate-200/80 bg-white/85 backdrop-blur-md',
        )}
      >
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link to="/" aria-label="RailFlow home">
            <Logo light={onHome} />
          </Link>
          <nav className="hidden items-center gap-1 md:flex">
            {nav.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition',
                    onHome ? 'text-brand-100 hover:bg-white/10 hover:text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-ink',
                    isActive && (onHome ? 'bg-white/10 text-white' : 'bg-slate-100 text-ink'),
                  )
                }
              >
                <n.icon className="h-4 w-4" />
                {n.label}
              </NavLink>
            ))}
            <span className={cn('mx-2 h-5 w-px', onHome ? 'bg-white/20' : 'bg-slate-200')} />
            {user ? (
              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    'grid h-8 w-8 place-items-center rounded-full text-xs font-bold',
                    onHome ? 'bg-gold-500 text-brand-900' : 'bg-brand-100 text-brand-800',
                  )}
                >
                  {user.fullName
                    .split(' ')
                    .map((p) => p[0])
                    .slice(0, 2)
                    .join('')}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  className={onHome ? 'text-brand-100 hover:bg-white/10 hover:text-white' : ''}
                  onClick={() => logout().then(() => navigate('/'))}
                >
                  <LogOut className="h-4 w-4" /> Sign out
                </Button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className={onHome ? 'text-brand-100 hover:bg-white/10 hover:text-white' : ''}
                  onClick={() => navigate('/login')}
                >
                  Sign in
                </Button>
                <Button variant={onHome ? 'gold' : 'primary'} size="sm" onClick={() => navigate('/register')}>
                  Create account
                </Button>
              </div>
            )}
          </nav>
          <button
            type="button"
            className={cn('rounded-lg p-2 md:hidden', onHome ? 'text-white' : 'text-ink')}
            onClick={() => setOpen(!open)}
            aria-label="Menu"
          >
            {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
        {open && (
          <div className="space-y-1 border-t border-slate-200 bg-white px-4 py-3 md:hidden">
            {nav.map((n) => (
              <Link key={n.to} to={n.to} className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium hover:bg-slate-50">
                <n.icon className="h-4 w-4 text-slate-500" /> {n.label}
              </Link>
            ))}
            {user ? (
              <button
                type="button"
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium hover:bg-slate-50"
                onClick={() => logout().then(() => navigate('/'))}
              >
                <LogOut className="h-4 w-4 text-slate-500" /> Sign out ({user.fullName})
              </button>
            ) : (
              <div className="flex gap-2 pt-2">
                <Button variant="secondary" className="flex-1" onClick={() => navigate('/login')}>
                  Sign in
                </Button>
                <Button className="flex-1" onClick={() => navigate('/register')}>
                  Create account
                </Button>
              </div>
            )}
          </div>
        )}
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span>© {new Date().getFullYear()} RailFlow. A demo train ticketing platform.</span>
          <span>Times shown in Accra time (GMT).</span>
        </div>
      </footer>
    </div>
  );
}

export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  React.useEffect(() => {
    if (!user) navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`, { replace: true });
  }, [user, location, navigate]);
  return user ? children : null;
}

export function PageHeader({
  title,
  subtitle,
  children,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-[28px]">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}
