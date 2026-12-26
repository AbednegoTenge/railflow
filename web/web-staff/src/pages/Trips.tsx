import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Search, TrainFront } from 'lucide-react';
import * as React from 'react';
import { Link } from 'react-router';
import { Badge, Card, EmptyState, Skeleton } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { day, isoDate, time } from '@/lib/format';
import type { Trip } from '@/lib/types';

export function TripsPage() {
  const [date, setDate] = React.useState(isoDate());
  const [q, setQ] = React.useState('');
  const [showEarlier, setShowEarlier] = React.useState(false);
  const { data, isLoading } = useQuery({
    queryKey: ['trips', date],
    queryFn: () => api<Trip[]>(`/trips?date=${date}`),
    refetchInterval: 60_000,
  });
  const now = Date.now();
  const matching = (data ?? []).filter((t) => {
    const hay = `${t.route.name} ${t.train.name} ${t.train.code} ${t.stops.map((s) => s.station.name).join(' ')}`.toLowerCase();
    return hay.includes(q.toLowerCase());
  });
  const hiddenCount = matching.filter((t) => new Date(t.arrivalAt).getTime() < now).length;
  const filtered = showEarlier ? matching : matching.filter((t) => new Date(t.arrivalAt).getTime() >= now);
  const firstUpcoming = filtered.findIndex((t) => new Date(t.arrivalAt).getTime() > now);

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Choose a train</h1>
          <p className="text-sm text-slate-500">Pick the departure you're checking tickets for.</p>
        </div>
        <div className="flex gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input placeholder="Station or train" value={q} onChange={(e) => setQ(e.target.value)} className="w-52 pl-9" />
          </div>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-40" />
        </div>
      </div>
      {hiddenCount > 0 && (
        <button
          type="button"
          onClick={() => setShowEarlier(!showEarlier)}
          className="mb-3 text-sm font-medium text-brand-700 hover:text-brand-900"
        >
          {showEarlier ? 'Hide' : 'Show'} {hiddenCount} earlier {hiddenCount === 1 ? 'train' : 'trains'} that already arrived
        </button>
      )}
      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-16" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState icon={<TrainFront className="h-6 w-6" />} title="No trains">
            No departures match on {day(`${date}T12:00:00Z`)}.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-slate-100">
            {filtered.map((t, i) => {
              const departed = new Date(t.departureAt).getTime() < now;
              const done = new Date(t.arrivalAt).getTime() < now;
              return (
                <li key={t.id}>
                  <Link
                    to={`/trips/${t.id}`}
                    className={cn(
                      'flex items-center gap-4 px-5 py-4 transition hover:bg-slate-50',
                      done && 'opacity-50',
                      i === firstUpcoming && 'bg-brand-50/50',
                    )}
                  >
                    <div className="w-14 text-center">
                      <div className="tabular text-lg font-bold">{time(t.departureAt)}</div>
                      {t.delayMinutes > 0 && <div className="text-xs font-semibold text-amber-700">+{t.delayMinutes}m</div>}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold">{t.route.name}</div>
                      <div className="truncate text-sm text-slate-500">
                        {t.train.name} ({t.train.code}) · {t.stops.map((s) => s.station.code).join(' → ')}
                      </div>
                    </div>
                    {t.status === 'CANCELLED' ? (
                      <Badge tone="red">Cancelled</Badge>
                    ) : done ? (
                      <Badge>Arrived</Badge>
                    ) : departed ? (
                      <Badge tone="blue">En route</Badge>
                    ) : (
                      <Badge tone="green">Boarding soon</Badge>
                    )}
                    <ChevronRight className="h-5 w-5 text-slate-300" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
