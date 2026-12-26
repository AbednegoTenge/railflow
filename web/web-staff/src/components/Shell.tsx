import { LogOut } from 'lucide-react';
import * as React from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import { Logo } from '@/components/Logo';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';

export function Shell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  React.useEffect(() => {
    if (!user) navigate(`/login?next=${encodeURIComponent(location.pathname)}`, { replace: true });
  }, [user, location.pathname, navigate]);
  if (!user) return null;

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 bg-brand-900 text-white">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6">
          <Link to="/">
            <Logo light suffix="Staff" />
          </Link>
          <div className="flex items-center gap-3">
            <span className="hidden text-sm text-brand-100 sm:block">
              {user.fullName} · <span className="text-gold-400">{user.role.toLowerCase()}</span>
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="text-brand-100 hover:bg-white/10 hover:text-white"
              onClick={() => logout().then(() => navigate('/login'))}
            >
              <LogOut className="h-4 w-4" /> Sign out
            </Button>
          </div>
        </div>
      </header>
      <Outlet />
    </div>
  );
}
