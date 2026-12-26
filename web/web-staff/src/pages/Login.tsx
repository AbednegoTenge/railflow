import { useMutation } from '@tanstack/react-query';
import { ScanLine } from 'lucide-react';
import * as React from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Logo } from '@/components/Logo';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export function LoginPage() {
  const { login, logout } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const m = useMutation({
    mutationFn: async () => {
      const user = await login(email, password);
      if (user.role === 'PASSENGER') {
        await logout();
        throw new Error('This app is for station staff. Passengers can use the RailFlow website.');
      }
    },
    onSuccess: () => navigate(params.get('next') ?? '/', { replace: true }),
  });

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-brand-900 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.06]"
          style={{ backgroundImage: 'repeating-linear-gradient(115deg,#fff 0 2px,transparent 2px 22px)' }}
        />
        <Logo light suffix="Staff" />
        <div className="relative">
          <ScanLine className="mb-6 h-12 w-12 text-gold-400" />
          <h1 className="text-4xl font-bold leading-tight">
            Check tickets at the gate,
            <br />
            in a second.
          </h1>
          <p className="mt-4 max-w-md text-brand-100">
            Scan QR codes with your device camera or type the ticket code. See who has boarded each train as it happens.
          </p>
        </div>
        <p className="relative text-sm text-brand-200">Staff access only.</p>
      </div>
      <div className="flex items-center justify-center px-4 py-12">
        <Card className="w-full max-w-sm p-7">
          <div className="mb-6 lg:hidden">
            <Logo suffix="Staff" />
          </div>
          <h2 className="text-xl font-bold">Sign in</h2>
          <p className="mb-6 mt-1 text-sm text-slate-500">Use your staff account.</p>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              m.mutate();
            }}
          >
            <Field label="Email">
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
            </Field>
            <Field label="Password">
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
              />
            </Field>
            {m.error && (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                {m.error instanceof ApiError || m.error instanceof Error ? m.error.message : 'Sign in failed'}
              </p>
            )}
            <Button type="submit" size="lg" className="w-full" loading={m.isPending}>
              Sign in
            </Button>
          </form>
          <button
            type="button"
            onClick={() => {
              setEmail('staff@railflow.dev');
              setPassword('Password123!');
            }}
            className="mt-4 w-full rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500 hover:bg-slate-100"
          >
            Demo: use <span className="font-mono">staff@railflow.dev</span>
          </button>
        </Card>
      </div>
    </div>
  );
}
