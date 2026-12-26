import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, Clock, XCircle } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/Shell';
import { Button } from '@/components/ui/button';
import { Badge, Card, Skeleton } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { isoDate, time } from '@/lib/format';
import type { Trip } from '@/lib/types';

const select = 'h-11 w-full rounded-xl bg-white px-3 text-sm ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-500';
const err = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong');

export function Timetable() {
  const qc = useQueryClient();
  const [date, setDate] = React.useState(isoDate());
  const trips = useQuery({ queryKey: ['trips', date], queryFn: () => api<Trip[]>(`/trips?date=${date}`) });
  const [delayFor, setDelayFor] = React.useState<Trip>();
  const [cancelFor, setCancelFor] = React.useState<Trip>();
  const [generate, setGenerate] = React.useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['trips'] });
  const now = Date.now();

  return (
    <>
      <PageHeader title="Timetable" subtitle="Departures for one day. Delay or cancel a trip and passengers are emailed automatically.">
        <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-44" />
        <Button onClick={() => setGenerate(true)}>
          <CalendarPlus className="h-4 w-4" /> Add departures
        </Button>
      </PageHeader>
      <Card className="overflow-hidden">
        {trips.isLoading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3 font-semibold">Departs</th>
                <th className="px-3 py-3 font-semibold">Route</th>
                <th className="hidden px-3 py-3 font-semibold lg:table-cell">Train</th>
                <th className="px-3 py-3 font-semibold">Arrives</th>
                <th className="px-3 py-3 font-semibold">Status</th>
                <th className="px-5 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {trips.data?.map((t) => {
                const done = new Date(t.arrivalAt).getTime() < now;
                return (
                  <tr key={t.id} className={cn(done && 'text-slate-400')}>
                    <td className="tabular px-5 py-3 font-semibold">{time(t.departureAt)}</td>
                    <td className="px-3 py-3">{t.route.name}</td>
                    <td className="hidden px-3 py-3 lg:table-cell">
                      {t.train.name} <span className="text-slate-400">({t.train.code})</span>
                    </td>
                    <td className="tabular px-3 py-3">{time(t.arrivalAt)}</td>
                    <td className="px-3 py-3">
                      {t.status === 'CANCELLED' ? (
                        <Badge tone="red">Cancelled</Badge>
                      ) : t.delayMinutes > 0 ? (
                        <Badge tone="gold">+{t.delayMinutes} min</Badge>
                      ) : done ? (
                        <Badge>Completed</Badge>
                      ) : (
                        <Badge tone="green">Scheduled</Badge>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right">
                      {t.status !== 'CANCELLED' && !done && (
                        <div className="flex justify-end gap-1">
                          <Button size="sm" variant="ghost" onClick={() => setDelayFor(t)}>
                            <Clock className="h-4 w-4" /> Delay
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-red-600 hover:bg-red-50 hover:text-red-700"
                            onClick={() => setCancelFor(t)}
                          >
                            <XCircle className="h-4 w-4" /> Cancel
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {trips.data?.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-16 text-center text-slate-500">
                    No departures on this day.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </Card>
      {delayFor && <DelayDialog trip={delayFor} onClose={() => setDelayFor(undefined)} onDone={refresh} />}
      {cancelFor && <CancelDialog trip={cancelFor} onClose={() => setCancelFor(undefined)} onDone={refresh} />}
      <GenerateDialog open={generate} onClose={() => setGenerate(false)} onDone={refresh} />
    </>
  );
}

function DelayDialog({ trip, onClose, onDone }: { trip: Trip; onClose: () => void; onDone: () => void }) {
  const [minutes, setMinutes] = React.useState(trip.delayMinutes || 15);
  const [reason, setReason] = React.useState('');
  const m = useMutation({
    mutationFn: () => api(`/trips/${trip.id}/delay`, { method: 'POST', json: { minutes, reason: reason || undefined } }),
    onSuccess: () => {
      toast.success('Delay announced. Passengers are being emailed.');
      onDone();
      onClose();
    },
    onError: err,
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Delay ${trip.train.name}, ${time(trip.departureAt)}`}
      description={trip.route.name}
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <Field label="Delay in minutes">
          <Input type="number" min={0} max={1440} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} />
        </Field>
        <Field label="Reason (shown to passengers)">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Signal fault near Nsawam" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button type="submit" loading={m.isPending}>
            Announce delay
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function CancelDialog({ trip, onClose, onDone }: { trip: Trip; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = React.useState('');
  const m = useMutation({
    mutationFn: () => api(`/trips/${trip.id}/cancel`, { method: 'POST', json: { reason } }),
    onSuccess: () => {
      toast.success('Trip cancelled. Bookings are being refunded.');
      onDone();
      onClose();
    },
    onError: err,
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Cancel ${trip.train.name}, ${time(trip.departureAt)}?`}
      description="Every booking on this trip is cancelled and refunded, and passengers get an email. This cannot be undone."
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <Field label="Reason (shown to passengers)">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} placeholder="e.g. Track maintenance" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Keep trip
          </Button>
          <Button type="submit" variant="danger" loading={m.isPending}>
            Cancel trip
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function GenerateDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const routes = useQuery({
    queryKey: ['routes'],
    queryFn: () => api<{ id: string; code: string; name: string }[]>('/routes'),
    enabled: open,
  });
  const trains = useQuery({
    queryKey: ['trains'],
    queryFn: () => api<{ id: string; code: string; name: string }[]>('/trains'),
    enabled: open,
  });
  const [form, setForm] = React.useState({ routeId: '', trainId: '', times: '09:00, 18:00', startDate: isoDate(1), days: 7 });
  const m = useMutation({
    mutationFn: () =>
      api<{ created: number }>('/trips/generate', {
        method: 'POST',
        json: {
          ...form,
          times: form.times
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
        },
      }),
    onSuccess: (r) => {
      toast.success(`${r.created} departures added`);
      onDone();
      onClose();
    },
    onError: err,
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Add departures"
      description="Creates the same departure times every day. Existing departures are skipped."
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <Field label="Route">
          <select className={select} value={form.routeId} onChange={(e) => setForm({ ...form, routeId: e.target.value })} required>
            <option value="">Choose…</option>
            {routes.data?.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Train">
          <select className={select} value={form.trainId} onChange={(e) => setForm({ ...form, trainId: e.target.value })} required>
            <option value="">Choose…</option>
            {trains.data?.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.code})
              </option>
            ))}
          </select>
        </Field>
        <Field label="Departure times" hint="24-hour, separated by commas">
          <Input value={form.times} onChange={(e) => setForm({ ...form, times: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="First day">
            <Input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
          </Field>
          <Field label="Number of days">
            <Input type="number" min={1} max={90} value={form.days} onChange={(e) => setForm({ ...form, days: Number(e.target.value) })} />
          </Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button type="submit" loading={m.isPending}>
            Add departures
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
