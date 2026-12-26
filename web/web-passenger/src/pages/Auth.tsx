import { useMutation } from '@tanstack/react-query';
import * as React from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Logo } from '@/components/Logo';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

function AuthLayout({ title, subtitle, children }: { title: string; subtitle: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mx-auto flex min-h-[calc(100vh-10rem)] max-w-md flex-col justify-center px-4 py-12">
      <div className="mb-6 flex justify-center">
        <Logo />
      </div>
      <Card className="p-7">
        <h1 className="text-xl font-bold">{title}</h1>
        <p className="mb-6 mt-1 text-sm text-slate-500">{subtitle}</p>
        {children}
      </Card>
    </div>
  );
}

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const m = useMutation({
    mutationFn: () => login(email, password),
    onSuccess: () => navigate(params.get('next') ?? '/', { replace: true }),
  });

  return (
    <AuthLayout
      title="Welcome back"
      subtitle={
        <>
          New here?{' '}
          <Link
            className="font-semibold text-brand-700"
            to={`/register${params.get('next') ? `?next=${encodeURIComponent(params.get('next')!)}` : ''}`}
          >
            Create an account
          </Link>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <Field label="Email">
          <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </Field>
        <Field label="Password">
          <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        {m.error && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {m.error instanceof ApiError ? m.error.message : 'Sign in failed'}
          </p>
        )}
        <Button type="submit" className="w-full" size="lg" loading={m.isPending}>
          Sign in
        </Button>
      </form>
      <button
        type="button"
        onClick={() => {
          setEmail('passenger@railflow.dev');
          setPassword('Password123!');
        }}
        className="mt-4 w-full rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500 hover:bg-slate-100"
      >
        Demo: use <span className="font-mono">passenger@railflow.dev</span>
      </button>
    </AuthLayout>
  );
}

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [form, setForm] = React.useState({ fullName: '', email: '', phone: '', password: '' });
  const m = useMutation({
    mutationFn: () => register({ ...form, phone: form.phone || undefined }),
    onSuccess: () => navigate(params.get('next') ?? '/', { replace: true }),
  });
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  return (
    <AuthLayout
      title="Create your account"
      subtitle={
        <>
          Already have one?{' '}
          <Link className="font-semibold text-brand-700" to="/login">
            Sign in
          </Link>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <Field label="Full name">
          <Input autoComplete="name" value={form.fullName} onChange={set('fullName')} required minLength={2} />
        </Field>
        <Field label="Email">
          <Input type="email" autoComplete="email" value={form.email} onChange={set('email')} required />
        </Field>
        <Field label="Phone (optional)">
          <Input type="tel" autoComplete="tel" value={form.phone} onChange={set('phone')} />
        </Field>
        <Field label="Password" hint="At least 8 characters.">
          <Input type="password" autoComplete="new-password" value={form.password} onChange={set('password')} required minLength={8} />
        </Field>
        {m.error && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {m.error instanceof ApiError ? m.error.message : 'Could not create account'}
          </p>
        )}
        <Button type="submit" className="w-full" size="lg" loading={m.isPending}>
          Create account
        </Button>
      </form>
    </AuthLayout>
  );
}
