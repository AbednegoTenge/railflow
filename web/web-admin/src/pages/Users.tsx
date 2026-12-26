import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/Shell';
import { Button } from '@/components/ui/button';
import { Badge, Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { dateTime } from '@/lib/format';

interface User {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: 'PASSENGER' | 'STAFF' | 'ADMIN';
  createdAt: string;
}
const tone = { ADMIN: 'gold', STAFF: 'blue', PASSENGER: 'slate' } as const;

export function UsersPage() {
  const qc = useQueryClient();
  const [role, setRole] = React.useState('');
  const [open, setOpen] = React.useState(false);
  const { data } = useQuery({ queryKey: ['users', role], queryFn: () => api<User[]>(`/users?limit=200${role ? `&role=${role}` : ''}`) });
  const [f, setF] = React.useState({ fullName: '', email: '', password: '', role: 'STAFF' });
  const m = useMutation({
    mutationFn: () => api('/users', { method: 'POST', json: f }),
    onSuccess: () => {
      toast.success('Account created');
      setOpen(false);
      setF({ fullName: '', email: '', password: '', role: 'STAFF' });
      qc.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not create account'),
  });

  return (
    <>
      <PageHeader title="Users" subtitle="Passengers sign up themselves. Create staff and admin accounts here.">
        <Button onClick={() => setOpen(true)}>
          <UserPlus className="h-4 w-4" /> New staff account
        </Button>
      </PageHeader>
      <div className="mb-4 flex gap-2">
        {[
          ['', 'Everyone'],
          ['PASSENGER', 'Passengers'],
          ['STAFF', 'Staff'],
          ['ADMIN', 'Admins'],
        ].map(([v, l]) => (
          <button
            type="button"
            key={v}
            onClick={() => setRole(v)}
            className={cn(
              'rounded-full px-3.5 py-1.5 text-sm font-medium ring-1',
              role === v ? 'bg-brand-800 text-white ring-brand-800' : 'bg-white text-slate-600 ring-slate-200',
            )}
          >
            {l}
          </button>
        ))}
      </div>
      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-5 py-3 font-semibold">Name</th>
              <th className="px-3 py-3 font-semibold">Email</th>
              <th className="px-3 py-3 font-semibold">Role</th>
              <th className="hidden px-5 py-3 font-semibold md:table-cell">Joined</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data?.map((u) => (
              <tr key={u.id}>
                <td className="px-5 py-3 font-medium">{u.fullName}</td>
                <td className="px-3 py-3 text-slate-600">{u.email}</td>
                <td className="px-3 py-3">
                  <Badge tone={tone[u.role]}>{u.role.toLowerCase()}</Badge>
                </td>
                <td className="hidden px-5 py-3 text-slate-500 md:table-cell">{dateTime(u.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Dialog open={open} onOpenChange={setOpen} title="New staff account" description="They can sign in to the staff app straight away.">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Full name">
            <Input value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} required />
          </Field>
          <Field label="Email">
            <Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required />
          </Field>
          <Field label="Temporary password" hint="At least 8 characters.">
            <Input type="text" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required minLength={8} />
          </Field>
          <Field label="Role">
            <div className="grid grid-cols-2 gap-2">
              {['STAFF', 'ADMIN'].map((r) => (
                <button
                  type="button"
                  key={r}
                  onClick={() => setF({ ...f, role: r })}
                  className={cn(
                    'rounded-xl py-2.5 text-sm font-medium ring-1',
                    f.role === r ? 'bg-brand-50 ring-2 ring-brand-500' : 'ring-slate-200',
                  )}
                >
                  {r === 'STAFF' ? 'Station staff' : 'Administrator'}
                </button>
              ))}
            </div>
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={m.isPending}>
              Create account
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
