import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock, Download, MapPinned, XCircle } from 'lucide-react';
import * as React from 'react';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import { JourneyCard } from '@/components/JourneyCard';
import { Button, buttonVariants } from '@/components/ui/button';
import { Badge, Card, Skeleton } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { dateTime, money, time, titleCase } from '@/lib/format';
import type { Booking, Ticket } from '@/lib/types';

const statusUi = {
  CONFIRMED: { icon: CheckCircle2, tone: 'green' as const, title: "You're all set", text: 'Show a QR code to staff when you board.' },
  PENDING_PAYMENT: { icon: Clock, tone: 'gold' as const, title: 'Waiting for payment', text: 'Finish paying to get your tickets.' },
  CANCELLED: { icon: XCircle, tone: 'red' as const, title: 'Booking cancelled', text: '' },
  EXPIRED: {
    icon: XCircle,
    tone: 'slate' as const,
    title: 'Booking expired',
    text: 'It was not paid in time, so the seats were released.',
  },
};

export function BookingDetail() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const [confirm, setConfirm] = React.useState(false);
  const booking = useQuery({
    queryKey: ['booking', id],
    queryFn: () => api<Booking>(`/bookings/${id}`),
  });
  const tickets = useQuery({
    queryKey: ['tickets', id],
    queryFn: () => api<Ticket[]>(`/tickets?bookingId=${id}`),
    enabled: booking.data?.status === 'CONFIRMED' || booking.data?.status === 'CANCELLED',
    refetchInterval: (q) => (booking.data?.status === 'CONFIRMED' && (q.state.data?.length ?? 0) === 0 ? 1000 : false),
  });
  const cancel = useMutation({
    mutationFn: () => api<Booking>(`/bookings/${id}/cancel`, { method: 'POST', json: {} }),
    onSuccess: (b) => {
      qc.setQueryData(['booking', id], b);
      setConfirm(false);
      toast.success(b.status === 'CANCELLED' ? 'Booking cancelled. Your refund is on its way.' : 'Updated');
      setTimeout(() => tickets.refetch(), 1500);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not cancel'),
  });

  const b = booking.data;
  if (!b)
    return (
      <div className="mx-auto max-w-4xl px-4 py-8">
        <Skeleton className="h-80" />
      </div>
    );
  const ui = statusUi[b.status];
  const upcoming = new Date(b.from.departureAt).getTime() > Date.now();

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <Card className="mb-6 flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
        <div
          className={cn(
            'grid h-12 w-12 shrink-0 place-items-center rounded-2xl',
            {
              green: 'bg-brand-50 text-brand-700',
              gold: 'bg-amber-50 text-amber-700',
              red: 'bg-red-50 text-red-600',
              slate: 'bg-slate-100 text-slate-500',
            }[ui.tone],
          )}
        >
          <ui.icon className="h-6 w-6" />
        </div>
        <div className="flex-1">
          <h1 className="text-xl font-bold">{ui.title}</h1>
          <p className="text-sm text-slate-500">{b.status === 'CANCELLED' ? b.cancelReason : ui.text}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {b.status === 'PENDING_PAYMENT' && (
            <Link to={`/bookings/${id}/pay`} className={buttonVariants({})}>
              Pay {money(b.totalAmount, b.currency)}
            </Link>
          )}
          {b.status === 'CONFIRMED' && (
            <Link to={`/track/${b.tripId}`} className={buttonVariants({ variant: 'secondary' })}>
              <MapPinned className="h-4 w-4" /> Track train
            </Link>
          )}
          {(b.status === 'CONFIRMED' || b.status === 'PENDING_PAYMENT') && upcoming && (
            <Button variant="danger" onClick={() => setConfirm(true)}>
              Cancel
            </Button>
          )}
        </div>
      </Card>

      <JourneyCard {...b} reference={b.reference}>
        <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 border-t border-slate-100 pt-4 text-sm text-slate-500">
          <span>
            {b.seats.length} {b.seats.length === 1 ? 'passenger' : 'passengers'}
          </span>
          <span>Total {money(b.totalAmount, b.currency)}</span>
          <span>Booked {dateTime(b.createdAt)}</span>
        </div>
      </JourneyCard>

      {(b.status === 'CONFIRMED' || (tickets.data?.length ?? 0) > 0) && (
        <>
          <h2 className="mb-4 mt-8 text-lg font-semibold">Tickets</h2>
          <div className="grid gap-5 sm:grid-cols-2">
            {tickets.data?.length === 0 && [0, 1].slice(0, b.seats.length).map((i) => <Skeleton key={i} className="h-96" />)}
            {tickets.data?.map((t) => (
              <TicketPass key={t.id} t={t} />
            ))}
          </div>
        </>
      )}

      <Dialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Cancel this booking?"
        description={
          b.status === 'CONFIRMED'
            ? `You'll get a full refund of ${money(b.totalAmount, b.currency)}. Your tickets will stop working.`
            : 'Your held seats will be released.'
        }
      >
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirm(false)}>
            Keep booking
          </Button>
          <Button variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate()}>
            Yes, cancel
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

function TicketPass({ t }: { t: Ticket }) {
  const void_ = t.status === 'VOID';
  return (
    <Card className={cn('relative overflow-hidden', void_ && 'opacity-60')}>
      <div className="flex items-center justify-between bg-gradient-to-r from-brand-800 to-brand-700 px-5 py-3 text-white">
        <span className="text-sm font-semibold">{t.passengerName}</span>
        <Badge tone={t.status === 'VALID' ? 'gold' : t.status === 'USED' ? 'blue' : 'red'} className="bg-white/90">
          {t.status === 'VALID' ? 'Valid' : t.status === 'USED' ? `Boarded ${t.usedAt ? time(t.usedAt) : ''}` : 'Void'}
        </Badge>
      </div>
      <div className="grid grid-cols-3 gap-2 px-5 py-4 text-sm">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-slate-500">Coach-seat</div>
          <div className="font-bold">{t.seatLabel}</div>
        </div>
        <div>
          <div className="text-[11px] uppercase tracking-wider text-slate-500">Class</div>
          <div className="font-bold">{titleCase(t.seatClass)}</div>
        </div>
        <div>
          <div className="text-[11px] uppercase tracking-wider text-slate-500">Departs</div>
          <div className="font-bold tabular">{time(t.from.departureAt)}</div>
        </div>
      </div>
      <div className="relative mx-5 border-t-2 border-dashed border-slate-200">
        <span className="absolute -left-8 -top-3 h-6 w-6 rounded-full bg-slate-50" />
        <span className="absolute -right-8 -top-3 h-6 w-6 rounded-full bg-slate-50" />
      </div>
      <div className="flex flex-col items-center px-5 pb-5 pt-4">
        <img src={t.qrDataUrl} alt={`QR code for ticket ${t.code}`} className={cn('h-48 w-48 rounded-lg', void_ && 'grayscale')} />
        <div className="mt-2 font-mono text-sm font-semibold tracking-widest text-slate-700">{t.code}</div>
        <a
          href={t.qrDataUrl}
          download={`${t.code}.png`}
          className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-brand-700 hover:text-brand-900"
        >
          <Download className="h-3.5 w-3.5" /> Save QR image
        </a>
      </div>
    </Card>
  );
}
