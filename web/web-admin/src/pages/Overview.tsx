import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CreditCard, Radio, ScanLine, Ticket, Wallet } from 'lucide-react';
import { Link } from 'react-router';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { PageHeader } from '@/components/Shell';
import { Badge, Card, Skeleton } from '@/components/ui/card';
import { api } from '@/lib/api';
import { dateTime, money } from '@/lib/format';
import type { Booking, TrainState } from '@/lib/types';

interface BookingStats {
  totals: { status: string; bookings: number; amount: number }[];
  daily: { day: string; bookings: number; revenue: number }[];
  topRoutes: { route_name: string; bookings: number; revenue: number }[];
}
type PaymentStats = { method: string; status: string; payments: number; amount: number }[];
interface TicketStats {
  validations: { result: string; scans: number }[];
  tickets: { status: string; tickets: number }[];
}

const BRAND = '#136b4e';
const GRID = '#e2e8f0';
const AXIS = { fontSize: 12, fill: '#64748b' };

function last30(daily: BookingStats['daily']) {
  const out = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400_000).toISOString().slice(0, 10);
    const hit = daily.find((x) => String(x.day).slice(0, 10) === d);
    out.push({
      day: d,
      label: new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
      revenue: Number(hit?.revenue ?? 0),
      bookings: Number(hit?.bookings ?? 0),
    });
  }
  return out;
}

function Kpi({ icon: Icon, label, value, sub }: { icon: typeof Wallet; label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <Card className="p-5">
      <div className="flex items-center gap-2 text-sm font-medium text-slate-500">
        <Icon className="h-4 w-4 text-brand-600" /> {label}
      </div>
      <div className="tabular mt-2 text-[28px] font-bold leading-none tracking-tight">{value}</div>
      {sub && <div className="mt-2 text-xs text-slate-500">{sub}</div>}
    </Card>
  );
}

function ChartTip({ active, payload, label, kind }: any) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-lg bg-white px-3 py-2 text-xs shadow-lift ring-1 ring-slate-200">
      <div className="font-semibold text-ink">{label ?? p.route_name}</div>
      <div className="mt-0.5 text-slate-600">
        {money(p.revenue)} · {p.bookings} {kind === 'route' ? 'confirmed bookings' : 'bookings'}
      </div>
    </div>
  );
}

export function Overview() {
  const bookings = useQuery({
    queryKey: ['stats', 'bookings'],
    queryFn: () => api<BookingStats>('/bookings/stats'),
    refetchInterval: 30_000,
  });
  const payments = useQuery({
    queryKey: ['stats', 'payments'],
    queryFn: () => api<PaymentStats>('/payments/stats'),
    refetchInterval: 30_000,
  });
  const tickets = useQuery({ queryKey: ['stats', 'tickets'], queryFn: () => api<TicketStats>('/tickets/stats'), refetchInterval: 30_000 });
  const live = useQuery({ queryKey: ['live'], queryFn: () => api<TrainState[]>('/tracking/live'), refetchInterval: 10_000 });
  const recent = useQuery({
    queryKey: ['bookings', 'recent'],
    queryFn: () => api<Booking[]>('/bookings?limit=8'),
    refetchInterval: 30_000,
  });

  const confirmed = bookings.data?.totals.find((t) => t.status === 'CONFIRMED');
  const paidOk = payments.data?.filter((p) => p.status === 'SUCCEEDED' || p.status === 'REFUNDED').reduce((s, p) => s + p.payments, 0) ?? 0;
  const paidAll = payments.data?.reduce((s, p) => s + p.payments, 0) ?? 0;
  const refunded = payments.data?.filter((p) => p.status === 'REFUNDED').reduce((s, p) => s + p.amount, 0) ?? 0;
  const scans = tickets.data?.validations.reduce((s, v) => s + v.scans, 0) ?? 0;
  const boarded = tickets.data?.validations.find((v) => v.result === 'VALID')?.scans ?? 0;
  const running = live.data?.filter((t) => t.status !== 'ARRIVED') ?? [];
  const late = running.filter((t) => t.delayMinutes >= 5);
  const series = last30(bookings.data?.daily ?? []);

  return (
    <>
      <PageHeader title="Overview" subtitle="Last 30 days. Figures refresh automatically." />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          icon={Wallet}
          label="Revenue"
          value={confirmed ? money(confirmed.amount) : <Skeleton className="h-7 w-28" />}
          sub={`${money(refunded)} refunded`}
        />
        <Kpi
          icon={Ticket}
          label="Confirmed bookings"
          value={confirmed?.bookings ?? 0}
          sub={`${bookings.data?.totals.reduce((s, t) => s + t.bookings, 0) ?? 0} created in total`}
        />
        <Kpi
          icon={CreditCard}
          label="Payment success"
          value={paidAll ? `${Math.round((paidOk / paidAll) * 100)}%` : '–'}
          sub={`${paidOk} of ${paidAll} attempts`}
        />
        <Kpi icon={ScanLine} label="Tickets scanned" value={scans} sub={`${boarded} boarded, ${scans - boarded} rejected`} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card className="p-5 xl:col-span-2">
          <h2 className="font-semibold">Revenue per day</h2>
          <p className="text-sm text-slate-500">Confirmed bookings, by booking date</p>
          <div className="mt-4 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={series} margin={{ left: 0, right: 8, top: 8 }}>
                <defs>
                  <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={BRAND} stopOpacity={0.25} />
                    <stop offset="100%" stopColor={BRAND} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} interval={6} />
                <YAxis
                  tick={AXIS}
                  tickLine={false}
                  axisLine={false}
                  width={56}
                  tickFormatter={(v) => `₵${v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v}`}
                />
                <Tooltip content={<ChartTip />} cursor={{ stroke: '#94a3b8', strokeDasharray: 4 }} />
                <Area
                  type="monotone"
                  dataKey="revenue"
                  stroke={BRAND}
                  strokeWidth={2}
                  fill="url(#rev)"
                  activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-semibold">
              <Radio className="h-4 w-4 text-brand-600" /> Trains now
            </h2>
            <span className="text-sm text-slate-500">
              {running.length} running · {late.length} late
            </span>
          </div>
          <ul className="mt-4 space-y-3">
            {running.slice(0, 7).map((t) => (
              <li key={t.tripId} className="flex items-center justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <div className="truncate font-medium">{t.trainName}</div>
                  <div className="truncate text-xs text-slate-500">
                    {t.origin.code} → {t.destination.code} · {Math.round(t.progress * 100)}%
                  </div>
                </div>
                {t.delayMinutes >= 2 ? (
                  <Badge tone={t.delayMinutes >= 15 ? 'red' : 'gold'}>+{t.delayMinutes} min</Badge>
                ) : (
                  <Badge tone="green">On time</Badge>
                )}
              </li>
            ))}
            {running.length === 0 && <li className="py-8 text-center text-sm text-slate-500">No trains running right now.</li>}
          </ul>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card className="p-5">
          <h2 className="font-semibold">Top routes by revenue</h2>
          {(bookings.data?.topRoutes.length ?? 0) === 0 ? (
            <p className="py-20 text-center text-sm text-slate-500">No confirmed bookings yet.</p>
          ) : (
            <TopRoutes rows={bookings.data!.topRoutes.slice(0, 6)} />
          )}
        </Card>
        <Card className="overflow-hidden xl:col-span-2">
          <div className="flex items-center justify-between p-5 pb-3">
            <h2 className="font-semibold">Latest bookings</h2>
            <Link to="/bookings" className="flex items-center gap-1 text-sm font-semibold text-brand-700">
              All bookings <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <table className="w-full text-sm">
            <tbody className="divide-y divide-slate-100">
              {recent.data?.map((b) => (
                <tr key={b.id}>
                  <td className="px-5 py-3 font-mono text-xs font-semibold">{b.reference}</td>
                  <td className="px-3 py-3">
                    <div className="font-medium">
                      {b.from.code} → {b.to.code}
                    </div>
                    <div className="text-xs text-slate-500">{dateTime(b.from.departureAt)}</div>
                  </td>
                  <td className="hidden px-3 py-3 text-slate-600 md:table-cell">{b.seats.length} seats</td>
                  <td className="tabular px-3 py-3 text-right">{money(b.totalAmount, b.currency)}</td>
                  <td className="px-5 py-3 text-right">
                    <StatusBadge status={b.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </>
  );
}

export function StatusBadge({ status }: { status: Booking['status'] }) {
  const map = {
    CONFIRMED: ['green', 'Confirmed'],
    PENDING_PAYMENT: ['gold', 'Awaiting payment'],
    CANCELLED: ['red', 'Cancelled'],
    EXPIRED: ['slate', 'Expired'],
  } as const;
  return <Badge tone={map[status][0]}>{map[status][1]}</Badge>;
}

function TopRoutes({ rows }: { rows: BookingStats['topRoutes'] }) {
  const max = Math.max(...rows.map((r) => Number(r.revenue)), 1);
  return (
    <ul className="mt-4 space-y-4">
      {rows.map((r) => (
        <li key={r.route_name} title={`${r.route_name}: ${money(Number(r.revenue), 'GHS')} from ${r.bookings} bookings`}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate font-medium text-slate-700">{r.route_name}</span>
            <span className="tabular shrink-0 text-slate-600">{money(Number(r.revenue), 'GHS')}</span>
          </div>
          <div className="mt-1.5 h-2 rounded-full bg-slate-100">
            <div className="h-2 rounded-full" style={{ width: `${(Number(r.revenue) / max) * 100}%`, background: BRAND }} />
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {r.bookings} {Number(r.bookings) === 1 ? 'booking' : 'bookings'}
          </div>
        </li>
      ))}
    </ul>
  );
}
