import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, ChevronLeft, ChevronRight, TrainFront } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router';
import { PageHeader } from '@/components/Shell';
import { Badge, Card, EmptyState, Skeleton } from '@/components/ui/card';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { day, duration, isoDate, money, time, titleCase } from '@/lib/format';
import type { SearchResult, Station } from '@/lib/types';

const shift = (date: string, n: number) => new Date(new Date(`${date}T12:00:00Z`).getTime() + n * 86400_000).toISOString().slice(0, 10);

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const date = params.get('date') ?? isoDate();

  const { data: stations = [] } = useQuery({ queryKey: ['stations'], queryFn: () => api<Station[]>('/stations') });
  const { data, isLoading } = useQuery({
    queryKey: ['search', from, to, date],
    queryFn: () => api<SearchResult[]>(`/trips?from=${from}&to=${to}&date=${date}`),
    enabled: Boolean(from && to),
  });
  const name = (code: string) => stations.find((s) => s.code === code)?.name ?? code;
  const days = Array.from({ length: 7 }, (_, i) => shift(date, i - 3)).filter((d) => d >= isoDate() && d <= isoDate(13));

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            {name(from)} <ArrowRight className="h-6 w-6 text-slate-400" /> {name(to)}
          </span>
        }
        subtitle={data ? `${data.length} ${data.length === 1 ? 'train' : 'trains'} on ${day(`${date}T12:00:00Z`)}` : 'Searching…'}
      />

      <div className="mb-6 flex items-center gap-2">
        <button
          type="button"
          disabled={date <= isoDate()}
          onClick={() => setParams({ from, to, date: shift(date, -1) })}
          className="grid h-10 w-10 place-items-center rounded-xl bg-white ring-1 ring-slate-200 disabled:opacity-40"
          aria-label="Previous day"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <div className="flex flex-1 gap-2 overflow-x-auto">
          {days.map((d) => (
            <button
              type="button"
              key={d}
              onClick={() => setParams({ from, to, date: d })}
              className={cn(
                'min-w-[84px] flex-1 rounded-xl px-3 py-2 text-center text-sm ring-1 transition',
                d === date
                  ? 'bg-brand-800 font-semibold text-white ring-brand-800'
                  : 'bg-white text-slate-600 ring-slate-200 hover:ring-slate-300',
              )}
            >
              {day(`${d}T12:00:00Z`)}
            </button>
          ))}
        </div>
        <button
          type="button"
          disabled={date >= isoDate(13)}
          onClick={() => setParams({ from, to, date: shift(date, 1) })}
          className="grid h-10 w-10 place-items-center rounded-xl bg-white ring-1 ring-slate-200 disabled:opacity-40"
          aria-label="Next day"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-4">
        {isLoading && [0, 1, 2].map((i) => <Skeleton key={i} className="h-40" />)}
        {data?.length === 0 && (
          <Card>
            <EmptyState icon={<TrainFront className="h-6 w-6" />} title="No trains on this day">
              Try another date, or check that this route has a direct service.
            </EmptyState>
          </Card>
        )}
        {data?.map((r, i) => {
          const departed = new Date(r.from.departureAt).getTime() < Date.now();
          const cancelled = r.status === 'CANCELLED';
          const disabled = departed || cancelled;
          return (
            <Card
              key={r.tripId}
              className={cn('animate-fade-up overflow-hidden', disabled && 'opacity-60')}
              style={{ animationDelay: `${i * 40}ms` }}
            >
              <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center">
                <div className="flex flex-1 items-center gap-4">
                  <div className="text-center">
                    <div className="tabular text-2xl font-bold">{time(r.from.departureAt)}</div>
                    <div className="text-xs font-medium text-slate-500">{r.from.code}</div>
                  </div>
                  <div className="flex flex-1 flex-col items-center">
                    <span className="text-xs text-slate-500">{duration(r.durationMinutes)}</span>
                    <div className="relative my-1.5 h-px w-full bg-slate-200">
                      <span className="absolute -top-1 left-0 h-2 w-2 rounded-full border-2 border-brand-600 bg-white" />
                      <span className="absolute -top-1 right-0 h-2 w-2 rounded-full bg-brand-600" />
                    </div>
                    <span className="text-xs text-slate-500">{r.train.name}</span>
                  </div>
                  <div className="text-center">
                    <div className="tabular text-2xl font-bold">{time(r.to.arrivalAt)}</div>
                    <div className="text-xs font-medium text-slate-500">{r.to.code}</div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 sm:w-[330px] sm:justify-end">
                  {cancelled && (
                    <Badge tone="red">
                      <AlertTriangle className="h-3 w-3" /> Cancelled
                    </Badge>
                  )}
                  {!cancelled && departed && <Badge>Departed</Badge>}
                  {!cancelled && r.delayMinutes > 0 && <Badge tone="gold">+{r.delayMinutes} min delay</Badge>}
                  {!disabled &&
                    r.classes.map((c) => (
                      <button
                        type="button"
                        key={c.class}
                        onClick={() => navigate(`/trips/${r.tripId}/seats?from=${r.from.code}&to=${r.to.code}&class=${c.class}`)}
                        className="group flex min-w-[96px] flex-1 basis-0 flex-col items-start rounded-xl bg-slate-50 px-3 py-2 text-left ring-1 ring-slate-200 transition hover:bg-brand-50 hover:ring-brand-300"
                      >
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 group-hover:text-brand-700">
                          {titleCase(c.class)}
                        </span>
                        <span className="tabular text-[15px] font-bold text-ink">{money(c.price, r.currency)}</span>
                      </button>
                    ))}
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
