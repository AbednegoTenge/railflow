import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Gauge, Radio, TrainFront } from 'lucide-react';
import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { TrainMap } from '@/components/TrainMap';
import { Badge, Card, EmptyState } from '@/components/ui/card';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { time } from '@/lib/format';
import type { TrainState, Trip } from '@/lib/types';
import { useLiveTrains } from '@/lib/useLiveTrains';

const statusText: Record<TrainState['status'], string> = {
  NOT_DEPARTED: 'Waiting to depart',
  AT_STATION: 'At station',
  RUNNING: 'On the move',
  ARRIVED: 'Arrived',
};

function DelayBadge({ minutes }: { minutes: number }) {
  if (minutes < 2) return <Badge tone="green">On time</Badge>;
  return <Badge tone={minutes >= 15 ? 'red' : 'gold'}>+{minutes} min</Badge>;
}

export function TrackAll() {
  const { trains, connected } = useLiveTrains();
  const navigate = useNavigate();
  const visible = trains.filter((t) => t.status !== 'ARRIVED').sort((a, b) => a.routeName.localeCompare(b.routeName));
  const onSelect = React.useCallback((id: string) => navigate(`/track/${id}`), [navigate]);

  return (
    <div className="grid h-[calc(100vh-4rem)] lg:grid-cols-[380px_1fr]">
      <aside className="order-2 overflow-y-auto border-r border-slate-200 bg-white lg:order-1">
        <div className="sticky top-0 z-10 border-b border-slate-100 bg-white/95 px-5 py-4 backdrop-blur">
          <h1 className="text-lg font-bold">Live trains</h1>
          <p className="flex items-center gap-2 text-sm text-slate-500">
            <span className={cn('h-2 w-2 rounded-full', connected ? 'bg-brand-500' : 'bg-slate-300')} />
            {connected ? `${visible.length} trains on the network` : 'Connecting…'}
          </p>
        </div>
        {visible.length === 0 ? (
          <EmptyState icon={<TrainFront className="h-6 w-6" />} title="No trains running right now">
            Trains run between 06:00 and 21:00 Accra time.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-slate-100">
            {visible.map((t) => (
              <li key={t.tripId}>
                <Link to={`/track/${t.tripId}`} className="block px-5 py-4 transition hover:bg-slate-50">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{t.trainName}</span>
                    <DelayBadge minutes={t.delayMinutes} />
                  </div>
                  <div className="mt-0.5 text-sm text-slate-500">
                    {t.origin.name} → {t.destination.name}
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-brand-500 transition-all duration-1000"
                      style={{ width: `${Math.round(t.progress * 100)}%` }}
                    />
                  </div>
                  <div className="mt-1.5 flex justify-between text-xs text-slate-500">
                    <span>
                      {statusText[t.status]}
                      {t.nextStop && ` · next ${t.nextStop.name}`}
                    </span>
                    {t.destination.eta && <span className="tabular">ETA {time(t.destination.eta)}</span>}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </aside>
      <TrainMap trains={visible} onSelect={onSelect} className="order-1 h-[50vh] lg:order-2 lg:h-full" />
    </div>
  );
}

export function TrackTrip() {
  const { tripId = '' } = useParams();
  const { trains, connected } = useLiveTrains(tripId);
  const trip = useQuery({ queryKey: ['trip', tripId], queryFn: () => api<Trip>(`/trips/${tripId}`) });
  const t = trains[0];
  const route = React.useMemo(() => trip.data?.stops.map((s) => s.station), [trip.data]);
  const delay = t?.delayMinutes ?? 0;

  return (
    <div className="grid h-[calc(100vh-4rem)] lg:grid-cols-[400px_1fr]">
      <aside className="order-2 overflow-y-auto border-r border-slate-200 bg-white lg:order-1">
        <div className="border-b border-slate-100 px-5 py-4">
          <Link to="/track" className="mb-3 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-ink">
            <ArrowLeft className="h-4 w-4" /> All trains
          </Link>
          <h1 className="text-xl font-bold">{trip.data?.train.name ?? '…'}</h1>
          <p className="text-sm text-slate-500">{trip.data?.route.name}</p>
          {t ? (
            <div className="mt-4 grid grid-cols-3 gap-2">
              <Card className="p-3 shadow-none">
                <div className="text-[11px] uppercase tracking-wider text-slate-500">Status</div>
                <div className="mt-0.5 text-sm font-semibold">{statusText[t.status]}</div>
              </Card>
              <Card className="p-3 shadow-none">
                <div className="text-[11px] uppercase tracking-wider text-slate-500">Speed</div>
                <div className="mt-0.5 flex items-center gap-1 text-sm font-semibold tabular">
                  <Gauge className="h-3.5 w-3.5 text-slate-400" />
                  {Math.round(t.speedKmh)} km/h
                </div>
              </Card>
              <Card className="p-3 shadow-none">
                <div className="text-[11px] uppercase tracking-wider text-slate-500">Delay</div>
                <div className="mt-1">
                  <DelayBadge minutes={t.delayMinutes} />
                </div>
              </Card>
            </div>
          ) : (
            <p className="mt-4 flex items-center gap-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
              <Radio className="h-4 w-4 text-slate-400" />
              {connected ? 'No live position yet. Tracking starts 15 minutes before departure.' : 'Connecting to live tracking…'}
            </p>
          )}
        </div>
        <ol className="relative px-5 py-5">
          {trip.data?.stops.map((s, i, all) => {
            const passed = t ? t.progress * all[all.length - 1].kmFromOrigin >= s.kmFromOrigin - 0.5 : false;
            const isNext = t?.nextStop?.code === s.station.code;
            const eta = new Date(new Date(s.scheduledArrival).getTime() + delay * 60000).toISOString();
            return (
              <li key={s.seq} className="relative flex gap-4 pb-6 last:pb-0">
                {i < all.length - 1 && (
                  <span className={cn('absolute left-[9px] top-5 h-full w-0.5', passed ? 'bg-brand-500' : 'bg-slate-200')} />
                )}
                <span
                  className={cn(
                    'relative z-10 mt-1 h-5 w-5 shrink-0 rounded-full border-[3px]',
                    passed
                      ? 'border-brand-600 bg-brand-600'
                      : isNext
                        ? 'border-gold-500 bg-white ring-4 ring-gold-500/20'
                        : 'border-slate-300 bg-white',
                  )}
                />
                <div className="flex flex-1 justify-between gap-3">
                  <div>
                    <div className={cn('font-semibold', !passed && !isNext && 'text-slate-600')}>{s.station.name}</div>
                    {isNext && <div className="text-xs font-medium text-amber-700">Next stop</div>}
                  </div>
                  <div className="text-right text-sm">
                    <div className={cn('tabular', delay >= 2 && !passed && 'text-slate-400 line-through')}>
                      {time(i === 0 ? s.scheduledDeparture : s.scheduledArrival)}
                    </div>
                    {delay >= 2 && !passed && <div className="tabular font-semibold text-amber-700">{time(eta)}</div>}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </aside>
      <TrainMap trains={trains} route={route} focusTripId={tripId} className="order-1 h-[45vh] lg:order-2 lg:h-full" />
    </div>
  );
}
