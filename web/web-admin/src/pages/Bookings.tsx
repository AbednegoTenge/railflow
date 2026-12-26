import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/Shell';
import { Button } from '@/components/ui/button';
import { Card, Skeleton } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { dateTime, money } from '@/lib/format';
import type { Booking } from '@/lib/types';
import { StatusBadge } from './Overview';

const statuses = [
  ['', 'All'],
  ['CONFIRMED', 'Confirmed'],
  ['PENDING_PAYMENT', 'Awaiting payment'],
  ['CANCELLED', 'Cancelled'],
  ['EXPIRED', 'Expired'],
];

export function Bookings() {
  const qc = useQueryClient();
  const [status, setStatus] = React.useState('');
  const [q, setQ] = React.useState('');
  const [open, setOpen] = React.useState<Booking>();
  const { data, isLoading } = useQuery({
    queryKey: ['bookings', status],
    queryFn: () => api<Booking[]>(`/bookings?limit=100${status ? `&status=${status}` : ''}`),
  });
  const rows = (data ?? []).filter((b) =>
    `${b.reference} ${b.seats.map((s) => s.passengerName).join(' ')} ${(b as any).userEmail ?? ''}`.toLowerCase().includes(q.toLowerCase()),
  );
  const cancel = useMutation({
    mutationFn: (id: string) =>
      api<Booking>(`/bookings/${id}/cancel`, { method: 'POST', json: { reason: 'Cancelled by RailFlow support' } }),
    onSuccess: () => {
      toast.success('Booking cancelled and refunded');
      setOpen(undefined);
      qc.invalidateQueries({ queryKey: ['bookings'] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not cancel'),
  });

  return (
    <>
      <PageHeader title="Bookings" subtitle="The latest 100 bookings across the network.">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input className="w-64 pl-9" placeholder="Reference, passenger or email" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </PageHeader>
      <div className="mb-4 flex flex-wrap gap-2">
        {statuses.map(([v, l]) => (
          <button
            type="button"
            key={v}
            onClick={() => setStatus(v)}
            className={cn(
              'rounded-full px-3.5 py-1.5 text-sm font-medium ring-1 transition',
              status === v ? 'bg-brand-800 text-white ring-brand-800' : 'bg-white text-slate-600 ring-slate-200 hover:ring-slate-300',
            )}
          >
            {l}
          </button>
        ))}
      </div>
      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3 font-semibold">Reference</th>
                <th className="px-3 py-3 font-semibold">Customer</th>
                <th className="px-3 py-3 font-semibold">Journey</th>
                <th className="hidden px-3 py-3 font-semibold lg:table-cell">Booked</th>
                <th className="px-3 py-3 text-right font-semibold">Amount</th>
                <th className="px-5 py-3 text-right font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((b) => (
                <tr key={b.id} onClick={() => setOpen(b)} className="cursor-pointer hover:bg-slate-50">
                  <td className="px-5 py-3 font-mono text-xs font-semibold">{b.reference}</td>
                  <td className="px-3 py-3">
                    <div className="font-medium">{(b as any).userName ?? b.seats[0]?.passengerName}</div>
                    <div className="text-xs text-slate-500">{(b as any).userEmail}</div>
                  </td>
                  <td className="px-3 py-3">
                    <div>
                      {b.from.name} → {b.to.name}
                    </div>
                    <div className="text-xs text-slate-500">
                      {dateTime(b.from.departureAt)} · {b.seats.length} seats
                    </div>
                  </td>
                  <td className="hidden px-3 py-3 text-slate-600 lg:table-cell">{dateTime(b.createdAt)}</td>
                  <td className="tabular px-3 py-3 text-right">{money(b.totalAmount, b.currency)}</td>
                  <td className="px-5 py-3 text-right">
                    <StatusBadge status={b.status} />
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-16 text-center text-slate-500">
                    No bookings found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </Card>
      {open && (
        <Dialog
          open
          onOpenChange={(o) => !o && setOpen(undefined)}
          title={`Booking ${open.reference}`}
          description={`${open.trainName} · ${open.routeName}`}
        >
          <div className="space-y-3 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-500">Journey</span>
              <span>
                {open.from.name} → {open.to.name}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Departs</span>
              <span>{dateTime(open.from.departureAt)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Status</span>
              <StatusBadge status={open.status} />
            </div>
            {open.cancelReason && (
              <div className="flex justify-between">
                <span className="text-slate-500">Reason</span>
                <span>{open.cancelReason}</span>
              </div>
            )}
            <div className="rounded-xl bg-slate-50 p-3">
              {open.seats.map((s) => (
                <div key={s.seatId} className="flex justify-between py-1">
                  <span>
                    {s.passengerName} · {s.label}
                  </span>
                  <span className="tabular">{money(s.price, open.currency)}</span>
                </div>
              ))}
              <div className="mt-1 flex justify-between border-t border-slate-200 pt-2 font-semibold">
                <span>Total</span>
                <span className="tabular">{money(open.totalAmount, open.currency)}</span>
              </div>
            </div>
            {(open.status === 'CONFIRMED' || open.status === 'PENDING_PAYMENT') &&
              new Date(open.from.departureAt).getTime() > Date.now() && (
                <Button variant="danger" className="w-full" loading={cancel.isPending} onClick={() => cancel.mutate(open.id)}>
                  Cancel and refund
                </Button>
              )}
          </div>
        </Dialog>
      )}
    </>
  );
}
