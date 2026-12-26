import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowRight, Armchair, Info } from 'lucide-react';
import * as React from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge, Card, Skeleton } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { dateTime, money, time, titleCase } from '@/lib/format';
import type { Booking, SeatClass, SeatMap, Trip } from '@/lib/types';

const MAX_SEATS = 6;

export function SeatsPage() {
  const { tripId = '' } = useParams();
  const [params] = useSearchParams();
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const navigate = useNavigate();
  const { user } = useAuth();

  const trip = useQuery({ queryKey: ['trip', tripId], queryFn: () => api<Trip>(`/trips/${tripId}`) });
  const seatmap = useQuery({ queryKey: ['seatmap', tripId], queryFn: () => api<SeatMap>(`/trips/${tripId}/seatmap`) });
  const availability = useQuery({
    queryKey: ['availability', tripId],
    queryFn: () => api<{ booked: string[]; held: string[] }>(`/trips/${tripId}/availability`),
    refetchInterval: 10_000,
  });

  const [coachId, setCoachId] = React.useState<string>();
  const [selected, setSelected] = React.useState<string[]>([]);
  const [names, setNames] = React.useState<Record<string, string>>({});

  React.useEffect(() => {
    if (!coachId && seatmap.data) {
      const wanted = params.get('class') as SeatClass | null;
      setCoachId((seatmap.data.coaches.find((c) => c.class === wanted) ?? seatmap.data.coaches[0]).id);
    }
  }, [seatmap.data, coachId, params]);

  const unavailable = new Set([...(availability.data?.booked ?? []), ...(availability.data?.held ?? [])]);
  const seatsById = new Map(
    seatmap.data?.coaches.flatMap((c) => c.seats.map((s) => [s.id, { ...s, coach: c.code, class: c.class }] as const)) ?? [],
  );
  const fromStop = trip.data?.stops.find((s) => s.station.code === from);
  const toStop = trip.data?.stops.find((s) => s.station.code === to);
  const priceOf = (cls: SeatClass) => {
    const f = trip.data?.fares.find((x) => x.class === cls);
    if (!f || !fromStop || !toStop) return 0;
    return Math.round((f.baseFare + f.pricePerKm * (toStop.kmFromOrigin - fromStop.kmFromOrigin)) * 100) / 100;
  };
  const total = selected.reduce((sum, id) => sum + priceOf(seatsById.get(id)!.class), 0);

  // Selected seats taken by someone else are dropped automatically.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only re-check when fresh availability arrives
  React.useEffect(() => {
    const lost = selected.filter((s) => unavailable.has(s));
    if (lost.length) {
      setSelected((sel) => sel.filter((s) => !unavailable.has(s)));
      toast.warning('A seat you picked was just taken by someone else.');
    }
  }, [availability.data]);

  const toggle = (id: string) => {
    if (selected.includes(id)) return setSelected(selected.filter((s) => s !== id));
    if (selected.length >= MAX_SEATS) return toast.info(`You can book up to ${MAX_SEATS} seats at once.`);
    setSelected([...selected, id]);
    if (selected.length === 0 && user && !names[id]) setNames((n) => ({ ...n, [id]: user.fullName }));
  };

  const book = useMutation({
    mutationFn: async () => {
      const hold = await api<{ holdId: string }>('/holds', { method: 'POST', json: { tripId, seatIds: selected } });
      return api<Booking>('/bookings', {
        method: 'POST',
        json: {
          holdId: hold.holdId,
          fromStation: from,
          toStation: to,
          passengers: selected.map((seatId) => ({ seatId, name: names[seatId]?.trim() })),
        },
      });
    },
    onSuccess: (b) => navigate(`/bookings/${b.id}/pay`),
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Could not reserve these seats');
      availability.refetch();
    },
  });

  const continueClicked = () => {
    if (!user) return navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
    if (selected.some((id) => (names[id]?.trim().length ?? 0) < 2)) return toast.error('Add a name for every passenger');
    book.mutate();
  };

  const coach = seatmap.data?.coaches.find((c) => c.id === coachId);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      {trip.data && fromStop && toStop ? (
        <div className="mb-6">
          <h1 className="text-2xl font-bold tracking-tight">Choose your seats</h1>
          <p className="mt-1 text-sm text-slate-500">
            {trip.data.train.name} · {fromStop.station.name} {time(fromStop.scheduledDeparture)} → {toStop.station.name}{' '}
            {time(toStop.scheduledArrival)} · {dateTime(fromStop.scheduledDeparture).split(',')[0]}
          </p>
        </div>
      ) : (
        <Skeleton className="mb-6 h-14 w-96" />
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <Card className="p-5">
          <div className="mb-5 flex gap-2 overflow-x-auto pb-1">
            {seatmap.data?.coaches.map((c) => {
              const free = c.seats.filter((s) => !unavailable.has(s.id)).length;
              return (
                <button
                  type="button"
                  key={c.id}
                  onClick={() => setCoachId(c.id)}
                  className={cn(
                    'min-w-[120px] rounded-xl px-4 py-2.5 text-left ring-1 transition',
                    c.id === coachId ? 'bg-brand-800 text-white ring-brand-800' : 'bg-white ring-slate-200 hover:ring-slate-300',
                  )}
                >
                  <div className="text-sm font-semibold">Coach {c.code}</div>
                  <div className={cn('text-xs', c.id === coachId ? 'text-brand-100' : 'text-slate-500')}>
                    {titleCase(c.class)} · {free} free
                  </div>
                </button>
              );
            })}
          </div>

          {coach ? (
            <div className="overflow-x-auto">
              <div className="mx-auto w-fit rounded-[28px] border-2 border-slate-200 bg-slate-50 px-6 py-5">
                <div className="mb-4 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <span>Front</span>
                  <span>
                    {titleCase(coach.class)} · {money(priceOf(coach.class))} per seat
                  </span>
                </div>
                <div className="space-y-2">
                  {Array.from({ length: coach.rows }, (_, r) => {
                    const row = coach.seats.filter((s) => s.row === r + 1);
                    const aisleAfter = Math.floor(coach.seatsPerRow / 2) || 1;
                    return (
                      // biome-ignore lint/suspicious/noArrayIndexKey: r is the row number
                      <div key={r} className="flex items-center gap-2">
                        <span className="w-5 text-right text-[11px] font-medium text-slate-400">{r + 1}</span>
                        {row.map((s) => {
                          const taken = unavailable.has(s.id);
                          const isSel = selected.includes(s.id);
                          return (
                            <React.Fragment key={s.id}>
                              <button
                                type="button"
                                disabled={taken}
                                onClick={() => toggle(s.id)}
                                title={taken ? `${s.label} is taken` : `Seat ${s.label}`}
                                className={cn(
                                  'grid h-11 w-11 place-items-center rounded-t-xl rounded-b-md text-xs font-semibold transition',
                                  taken && 'cursor-not-allowed bg-slate-200 text-slate-400',
                                  !taken &&
                                    !isSel &&
                                    'bg-white text-slate-700 shadow-sm ring-1 ring-slate-300 hover:-translate-y-0.5 hover:ring-brand-500',
                                  isSel && 'bg-gold-500 text-brand-900 shadow-md ring-2 ring-gold-600',
                                )}
                              >
                                {s.label}
                              </button>
                              {s.col === aisleAfter && <span className="w-6" />}
                            </React.Fragment>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="mt-5 flex flex-wrap justify-center gap-5 text-xs text-slate-600">
                <span className="flex items-center gap-2">
                  <span className="h-4 w-4 rounded bg-white ring-1 ring-slate-300" /> Available
                </span>
                <span className="flex items-center gap-2">
                  <span className="h-4 w-4 rounded bg-gold-500" /> Your selection
                </span>
                <span className="flex items-center gap-2">
                  <span className="h-4 w-4 rounded bg-slate-200" /> Taken
                </span>
              </div>
            </div>
          ) : (
            <Skeleton className="h-96" />
          )}
        </Card>

        <div className="lg:sticky lg:top-24 lg:self-start">
          <Card className="p-5">
            <h2 className="font-semibold">Passengers</h2>
            {selected.length === 0 ? (
              <div className="mt-4 flex items-start gap-3 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
                <Armchair className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" />
                Tap a seat on the plan to select it. You can pick up to {MAX_SEATS}.
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {selected.map((id, i) => {
                  const s = seatsById.get(id)!;
                  return (
                    <div key={id} className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-100">
                      <div className="mb-2 flex items-center justify-between text-sm">
                        <span className="font-medium">Passenger {i + 1}</span>
                        <span className="flex items-center gap-2">
                          <Badge tone="green">
                            {s.coach}-{s.label}
                          </Badge>
                          <span className="tabular text-slate-600">{money(priceOf(s.class))}</span>
                        </span>
                      </div>
                      <Input
                        placeholder="Full name as on ID"
                        value={names[id] ?? ''}
                        onChange={(e) => setNames({ ...names, [id]: e.target.value })}
                      />
                    </div>
                  );
                })}
              </div>
            )}
            <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4">
              <span className="text-sm text-slate-500">Total</span>
              <span className="tabular text-2xl font-bold">{money(total)}</span>
            </div>
            <Button className="mt-4 w-full" size="lg" disabled={selected.length === 0} loading={book.isPending} onClick={continueClicked}>
              {user ? 'Continue to payment' : 'Sign in to continue'} <ArrowRight className="h-4 w-4" />
            </Button>
            <p className="mt-3 flex items-start gap-2 text-xs text-slate-500">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Seats are held for 10 minutes while you pay.
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}
