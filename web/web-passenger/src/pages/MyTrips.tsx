import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Ticket } from 'lucide-react';
import * as Tabs from '@radix-ui/react-tabs';
import { Link } from 'react-router';
import { PageHeader } from '@/components/Shell';
import { buttonVariants } from '@/components/ui/button';
import { Badge, Card, EmptyState, Skeleton } from '@/components/ui/card';
import { api } from '@/lib/api';
import { day, money, time } from '@/lib/format';
import type { Booking } from '@/lib/types';

const tone = { CONFIRMED: 'green', PENDING_PAYMENT: 'gold', CANCELLED: 'red', EXPIRED: 'slate' } as const;
const label = { CONFIRMED: 'Confirmed', PENDING_PAYMENT: 'Awaiting payment', CANCELLED: 'Cancelled', EXPIRED: 'Expired' };

export function MyTrips() {
  const { data, isLoading } = useQuery({ queryKey: ['bookings'], queryFn: () => api<Booking[]>('/bookings?limit=100') });
  const now = Date.now();
  const upcoming =
    data?.filter((b) => new Date(b.to.arrivalAt).getTime() > now && ['CONFIRMED', 'PENDING_PAYMENT'].includes(b.status)) ?? [];
  const past = data?.filter((b) => !upcoming.includes(b)) ?? [];

  const list = (items: Booking[], empty: string) =>
    isLoading ? (
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
    ) : items.length === 0 ? (
      <Card>
        <EmptyState
          icon={<Ticket className="h-6 w-6" />}
          title={empty}
          action={
            <Link to="/" className={buttonVariants({})}>
              Find a train
            </Link>
          }
        />
      </Card>
    ) : (
      <div className="space-y-3">
        {items.map((b) => (
          <Link key={b.id} to={`/bookings/${b.id}`} className="block">
            <Card className="flex items-center gap-4 p-4 transition hover:shadow-lift sm:p-5">
              <div className="hidden w-16 shrink-0 rounded-xl bg-brand-50 py-2 text-center sm:block">
                <div className="text-xs font-semibold uppercase text-brand-700">{day(b.from.departureAt).split(' ')[0]}</div>
                <div className="text-xl font-bold text-brand-900">{day(b.from.departureAt).split(' ')[1]}</div>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 font-semibold">
                  {b.from.name} <ArrowRight className="h-4 w-4 text-slate-400" /> {b.to.name}
                </div>
                <div className="mt-0.5 text-sm text-slate-500">
                  {time(b.from.departureAt)}–{time(b.to.arrivalAt)} · {b.trainName} · {b.seats.length}{' '}
                  {b.seats.length === 1 ? 'seat' : 'seats'} · {money(b.totalAmount, b.currency)}
                </div>
              </div>
              <Badge tone={tone[b.status]}>{label[b.status]}</Badge>
            </Card>
          </Link>
        ))}
      </div>
    );

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <PageHeader title="My trips" subtitle="Your bookings and tickets." />
      <Tabs.Root defaultValue="upcoming">
        <Tabs.List className="mb-5 inline-flex gap-1 rounded-xl bg-slate-100 p-1">
          {[
            ['upcoming', `Upcoming (${upcoming.length})`],
            ['past', 'Past and cancelled'],
          ].map(([v, l]) => (
            <Tabs.Trigger
              key={v}
              value={v}
              className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 data-[state=active]:bg-white data-[state=active]:text-ink data-[state=active]:shadow-sm"
            >
              {l}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <Tabs.Content value="upcoming">{list(upcoming, 'No upcoming trips')}</Tabs.Content>
        <Tabs.Content value="past">{list(past, 'Nothing here yet')}</Tabs.Content>
      </Tabs.Root>
    </div>
  );
}
