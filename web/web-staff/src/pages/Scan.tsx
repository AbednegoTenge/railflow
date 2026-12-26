import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Scanner } from '@yudiel/react-qr-scanner';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CameraOff,
  CheckCircle2,
  Keyboard,
  Search,
  ShieldAlert,
  TrainFront,
  XCircle,
} from 'lucide-react';
import * as React from 'react';
import { Link, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Badge, Card, Skeleton } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { day, time, titleCase } from '@/lib/format';
import type { Manifest, ManifestTicket, Trip, ValidationResult } from '@/lib/types';

interface ScanOutcome {
  result: ValidationResult;
  ticket: ManifestTicket | null;
  at: number;
}

const resultUi: Record<ValidationResult, { title: string; tone: string; icon: typeof CheckCircle2; hint: string }> = {
  VALID: { title: 'Valid ticket', tone: 'bg-brand-600', icon: CheckCircle2, hint: 'Passenger may board.' },
  ALREADY_USED: { title: 'Already used', tone: 'bg-amber-500', icon: AlertTriangle, hint: 'This ticket was scanned before.' },
  WRONG_TRIP: { title: 'Wrong train', tone: 'bg-amber-500', icon: AlertTriangle, hint: 'Ticket is for a different departure.' },
  CANCELLED: { title: 'Ticket cancelled', tone: 'bg-red-600', icon: XCircle, hint: 'The booking was cancelled.' },
  NOT_FOUND: { title: 'Not found', tone: 'bg-red-600', icon: XCircle, hint: 'No ticket with this code.' },
  INVALID_SIGNATURE: { title: 'Fake QR code', tone: 'bg-red-600', icon: ShieldAlert, hint: 'The signature does not match. Do not accept.' },
  TRAIN_DEPARTED: {
    title: 'Train has left',
    tone: 'bg-amber-500',
    icon: TrainFront,
    hint: "Boarding checks close once the train leaves this passenger's station.",
  },
};

function beep(ok: boolean) {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = ok ? 880 : 220;
    g.gain.value = 0.08;
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + (ok ? 0.12 : 0.35));
  } catch {
    /* audio not available */
  }
}

export function ScanPage() {
  const { tripId = '' } = useParams();
  const qc = useQueryClient();
  const trip = useQuery({ queryKey: ['trip', tripId], queryFn: () => api<Trip>(`/trips/${tripId}`) });
  const manifest = useQuery({
    queryKey: ['manifest', tripId],
    queryFn: () => api<Manifest>(`/trips/${tripId}/manifest`),
    refetchInterval: 15_000,
  });
  const [camera, setCamera] = React.useState(false);
  const [code, setCode] = React.useState('');
  const [history, setHistory] = React.useState<ScanOutcome[]>([]);
  const [filter, setFilter] = React.useState('');
  const lastScan = React.useRef({ value: '', at: 0 });

  const validate = useMutation({
    mutationFn: (value: string) =>
      api<{ result: ValidationResult; ticket: ManifestTicket | null }>('/tickets/validate', {
        method: 'POST',
        json: { code: value, tripId },
      }),
    onSuccess: (r) => {
      beep(r.result === 'VALID');
      setHistory((h) => [{ ...r, at: Date.now() }, ...h].slice(0, 20));
      setCode('');
      qc.invalidateQueries({ queryKey: ['manifest', tripId] });
    },
  });

  const onScan = (value: string) => {
    // ignore the same code seen again within 3 seconds (camera keeps seeing it)
    if (value === lastScan.current.value && Date.now() - lastScan.current.at < 3000) return;
    lastScan.current = { value, at: Date.now() };
    if (!validate.isPending) validate.mutate(value);
  };

  const latest = history[0];
  const ui = latest ? resultUi[latest.result] : undefined;
  const m = manifest.data;
  const pct = m?.total ? Math.round((m.boarded / m.total) * 100) : 0;
  const tickets = (m?.tickets ?? []).filter((t) =>
    `${t.passengerName} ${t.seatLabel} ${t.code} ${t.bookingReference}`.toLowerCase().includes(filter.toLowerCase()),
  );

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <Link to="/" className="mb-3 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> All trains
      </Link>
      {trip.data ? (
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              {trip.data.train.name} · {time(trip.data.departureAt)}
            </h1>
            <p className="text-sm text-slate-500">
              {trip.data.route.name} · {day(trip.data.departureAt)}
            </p>
          </div>
          {trip.data.status === 'CANCELLED' && <Badge tone="red">This trip is cancelled</Badge>}
        </div>
      ) : (
        <Skeleton className="mb-6 h-12 w-80" />
      )}

      <div className="grid gap-6 lg:grid-cols-[440px_1fr]">
        <div className="space-y-4">
          <Card className="overflow-hidden">
            <div className="relative aspect-square bg-slate-900">
              {camera ? (
                <Scanner
                  onScan={(codes) => codes[0] && onScan(codes[0].rawValue)}
                  onError={() => setCamera(false)}
                  formats={['qr_code']}
                  allowMultiple
                  scanDelay={600}
                  sound={false}
                  styles={{ container: { width: '100%', height: '100%' }, video: { objectFit: 'cover' } }}
                />
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-4 text-slate-300">
                  <Camera className="h-12 w-12" />
                  <Button variant="gold" onClick={() => setCamera(true)}>
                    <Camera className="h-4 w-4" /> Start camera
                  </Button>
                  <p className="px-8 text-center text-xs text-slate-400">
                    Point the camera at the passenger's QR code. Works on phones and laptops.
                  </p>
                </div>
              )}
              {camera && (
                <>
                  <div className="pointer-events-none absolute inset-[18%] rounded-3xl border-4 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,.35)]" />
                  <button
                    type="button"
                    onClick={() => setCamera(false)}
                    className="absolute right-3 top-3 rounded-full bg-black/50 p-2 text-white hover:bg-black/70"
                    aria-label="Stop camera"
                  >
                    <CameraOff className="h-5 w-5" />
                  </button>
                </>
              )}
            </div>
            <form
              className="flex gap-2 p-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (code.trim()) validate.mutate(code.trim());
              }}
            >
              <div className="relative flex-1">
                <Keyboard className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  placeholder="Type ticket code, e.g. TK-7KQ2MXAB"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  className="pl-9 font-mono"
                />
              </div>
              <Button type="submit" loading={validate.isPending}>
                Check
              </Button>
            </form>
            {validate.error && (
              <p className="mx-4 mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                {validate.error instanceof ApiError ? validate.error.message : 'Check failed'}
              </p>
            )}
          </Card>

          {latest && ui && (
            <Card key={latest.at} className="animate-fade-up overflow-hidden">
              <div className={cn('flex items-center gap-3 px-5 py-4 text-white', ui.tone)}>
                <ui.icon className="h-8 w-8" />
                <div>
                  <div className="text-lg font-bold">{ui.title}</div>
                  <div className="text-sm opacity-90">{ui.hint}</div>
                </div>
              </div>
              {latest.ticket && (
                <div className="grid grid-cols-2 gap-3 p-5 text-sm">
                  <div className="col-span-2 text-lg font-semibold">{latest.ticket.passengerName}</div>
                  <div>
                    <div className="text-xs text-slate-500">Seat</div>
                    <div className="font-semibold">
                      {latest.ticket.seatLabel} · {titleCase(latest.ticket.seatClass)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Journey</div>
                    <div className="font-semibold">
                      {latest.ticket.from.code} → {latest.ticket.to.code}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Booking</div>
                    <div className="font-mono font-semibold">{latest.ticket.bookingReference}</div>
                  </div>
                  {latest.ticket.usedAt && (
                    <div>
                      <div className="text-xs text-slate-500">Scanned</div>
                      <div className="font-semibold">{time(latest.ticket.usedAt)}</div>
                    </div>
                  )}
                </div>
              )}
            </Card>
          )}
        </div>

        <Card className="flex flex-col overflow-hidden">
          <div className="border-b border-slate-100 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold">Passenger manifest</h2>
                <p className="text-sm text-slate-500">{m ? `${m.boarded} of ${m.total} boarded` : 'Loading…'}</p>
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input placeholder="Name, seat or code" value={filter} onChange={(e) => setFilter(e.target.value)} className="w-56 pl-9" />
              </div>
            </div>
            <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-brand-500 transition-all duration-700" style={{ width: `${pct}%` }} />
            </div>
          </div>
          <div className="max-h-[640px] flex-1 overflow-y-auto">
            {m && m.tickets.length === 0 ? (
              <p className="p-10 text-center text-sm text-slate-500">No tickets sold for this train yet.</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-2.5 font-semibold">Passenger</th>
                    <th className="px-3 py-2.5 font-semibold">Seat</th>
                    <th className="hidden px-3 py-2.5 font-semibold sm:table-cell">Journey</th>
                    <th className="px-5 py-2.5 text-right font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tickets.map((t) => (
                    <tr key={t.id} className={cn(t.status === 'VOID' && 'opacity-50')}>
                      <td className="px-5 py-3">
                        <div className="font-medium">{t.passengerName}</div>
                        <div className="font-mono text-xs text-slate-500">{t.code}</div>
                      </td>
                      <td className="px-3 py-3 font-semibold">{t.seatLabel}</td>
                      <td className="hidden px-3 py-3 text-slate-600 sm:table-cell">
                        {t.from.code} → {t.to.code}
                      </td>
                      <td className="px-5 py-3 text-right">
                        {t.status === 'USED' ? (
                          <Badge tone="green">Boarded {t.usedAt && time(t.usedAt)}</Badge>
                        ) : t.status === 'VOID' ? (
                          <Badge tone="red">Cancelled</Badge>
                        ) : (
                          <Badge>Not yet</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          {history.length > 1 && (
            <div className="border-t border-slate-100 p-4">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Recent scans</div>
              <div className="flex flex-wrap gap-2">
                {history.slice(1, 10).map((h) => (
                  <Badge
                    key={h.at}
                    tone={
                      h.result === 'VALID'
                        ? 'green'
                        : h.result === 'ALREADY_USED' || h.result === 'WRONG_TRIP' || h.result === 'TRAIN_DEPARTED'
                          ? 'gold'
                          : 'red'
                    }
                  >
                    {time(new Date(h.at))} · {h.ticket?.passengerName ?? resultUi[h.result].title}
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
