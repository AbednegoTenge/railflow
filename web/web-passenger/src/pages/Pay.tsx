import * as Tabs from '@radix-ui/react-tabs';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard, Lock, Smartphone, Timer } from 'lucide-react';
import * as React from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { JourneyCard } from '@/components/JourneyCard';
import { Button } from '@/components/ui/button';
import { Badge, Card, Skeleton } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { money, titleCase } from '@/lib/format';
import type { Booking } from '@/lib/types';

function useCountdown(until?: string) {
  const [now, setNow] = React.useState(Date.now());
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = until ? Math.max(0, new Date(until).getTime() - now) : 0;
  return { left, label: `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, '0')}` };
}

const formatCard = (v: string) =>
  v
    .replace(/\D/g, '')
    .slice(0, 16)
    .replace(/(.{4})/g, '$1 ')
    .trim();
const formatExpiry = (v: string) =>
  v
    .replace(/\D/g, '')
    .slice(0, 4)
    .replace(/^(\d{2})(\d)/, '$1/$2');

export function PayPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: booking } = useQuery({ queryKey: ['booking', id], queryFn: () => api<Booking>(`/bookings/${id}`) });
  const { left, label } = useCountdown(booking?.expiresAt);
  const [method, setMethod] = React.useState<'CARD' | 'MOBILE_MONEY'>('CARD');
  const [card, setCard] = React.useState({ number: '', expiry: '', cvc: '', name: '' });
  const [momo, setMomo] = React.useState({ phone: '', network: 'MTN' });
  const [error, setError] = React.useState<string>();

  const pay = useMutation({
    mutationFn: async () => {
      const json = method === 'CARD' ? { bookingId: id, method, card } : { bookingId: id, method, mobileMoney: momo };
      await api('/payments', { method: 'POST', json, headers: { 'Idempotency-Key': crypto.randomUUID() } });
      // Confirmation arrives asynchronously via events; wait for it.
      for (let i = 0; i < 30; i++) {
        const b = await api<Booking>(`/bookings/${id}`);
        if (b.status === 'CONFIRMED') return b;
        await new Promise((r) => setTimeout(r, 700));
      }
      return api<Booking>(`/bookings/${id}`);
    },
    onSuccess: (b) => {
      qc.setQueryData(['booking', id], b);
      toast.success('Payment received. Your tickets are ready!');
      navigate(`/bookings/${id}`, { replace: true });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Payment failed'),
  });

  if (booking && booking.status !== 'PENDING_PAYMENT') return <Navigate to={`/bookings/${id}`} replace />;

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Payment</h1>
        {booking && (
          <span
            className={cn(
              'flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold',
              left < 120_000 ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800',
            )}
          >
            <Timer className="h-4 w-4" /> Seats held for <span className="tabular">{label}</span>
          </span>
        )}
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <Card className="p-6">
          <Tabs.Root
            value={method}
            onValueChange={(v) => {
              setMethod(v as typeof method);
              setError(undefined);
            }}
          >
            <Tabs.List className="mb-6 grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
              {[
                { v: 'CARD', l: 'Card', i: CreditCard },
                { v: 'MOBILE_MONEY', l: 'Mobile money', i: Smartphone },
              ].map((t) => (
                <Tabs.Trigger
                  key={t.v}
                  value={t.v}
                  className="flex items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-semibold text-slate-600 transition data-[state=active]:bg-white data-[state=active]:text-ink data-[state=active]:shadow-sm"
                >
                  <t.i className="h-4 w-4" /> {t.l}
                </Tabs.Trigger>
              ))}
            </Tabs.List>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setError(undefined);
                pay.mutate();
              }}
            >
              <Tabs.Content value="CARD" className="space-y-4">
                <Field label="Card number" hint="Test cards: 4242 4242 4242 4242 succeeds, ending 0002 is declined.">
                  <Input
                    inputMode="numeric"
                    autoComplete="cc-number"
                    placeholder="1234 5678 9012 3456"
                    value={card.number}
                    onChange={(e) => setCard({ ...card, number: formatCard(e.target.value) })}
                    required={method === 'CARD'}
                  />
                </Field>
                <div className="grid grid-cols-2 gap-4">
                  <Field label="Expiry">
                    <Input
                      placeholder="MM/YY"
                      autoComplete="cc-exp"
                      value={card.expiry}
                      onChange={(e) => setCard({ ...card, expiry: formatExpiry(e.target.value) })}
                      required={method === 'CARD'}
                    />
                  </Field>
                  <Field label="CVC">
                    <Input
                      inputMode="numeric"
                      placeholder="123"
                      autoComplete="cc-csc"
                      maxLength={4}
                      value={card.cvc}
                      onChange={(e) => setCard({ ...card, cvc: e.target.value.replace(/\D/g, '') })}
                      required={method === 'CARD'}
                    />
                  </Field>
                </div>
                <Field label="Name on card">
                  <Input
                    autoComplete="cc-name"
                    value={card.name}
                    onChange={(e) => setCard({ ...card, name: e.target.value })}
                    required={method === 'CARD'}
                  />
                </Field>
              </Tabs.Content>
              <Tabs.Content value="MOBILE_MONEY" className="space-y-4">
                <Field label="Network">
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      ['MTN', 'MTN MoMo', 'bg-yellow-400'],
                      ['TELECEL', 'Telecel Cash', 'bg-red-500'],
                      ['AIRTELTIGO', 'AT Money', 'bg-blue-500'],
                    ].map(([v, l, c]) => (
                      <button
                        type="button"
                        key={v}
                        onClick={() => setMomo({ ...momo, network: v })}
                        className={cn(
                          'flex items-center gap-2 rounded-xl px-3 py-3 text-sm font-medium ring-1 transition',
                          momo.network === v ? 'bg-brand-50 ring-2 ring-brand-500' : 'bg-white ring-slate-200 hover:ring-slate-300',
                        )}
                      >
                        <span className={cn('h-3 w-3 rounded-full', c)} /> {l}
                      </button>
                    ))}
                  </div>
                </Field>
                <Field label="Phone number" hint="You'd normally approve the payment on your phone. Numbers ending 000 are declined.">
                  <Input
                    inputMode="tel"
                    placeholder="024 123 4567"
                    value={momo.phone}
                    onChange={(e) => setMomo({ ...momo, phone: e.target.value })}
                    required={method === 'MOBILE_MONEY'}
                  />
                </Field>
              </Tabs.Content>
              {(error || booking?.lastPaymentError) && (
                <div className="mt-5 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-100">
                  {error ?? booking?.lastPaymentError}. Please try again.
                </div>
              )}
              <Button type="submit" size="lg" className="mt-6 w-full" loading={pay.isPending} disabled={!booking || left === 0}>
                <Lock className="h-4 w-4" />{' '}
                {pay.isPending
                  ? method === 'MOBILE_MONEY'
                    ? 'Waiting for approval…'
                    : 'Processing…'
                  : `Pay ${booking ? money(booking.totalAmount, booking.currency) : ''}`}
              </Button>
              {left === 0 && booking && <p className="mt-3 text-center text-sm text-red-600">Time's up. Your seats were released.</p>}
            </form>
          </Tabs.Root>
        </Card>
        <div className="space-y-4">
          {booking ? (
            <JourneyCard {...booking} reference={booking.reference}>
              <div className="mt-5 space-y-2 border-t border-slate-100 pt-4 text-sm">
                {booking.seats.map((s) => (
                  <div key={s.seatId} className="flex items-center justify-between">
                    <span>
                      {s.passengerName} <Badge className="ml-1">{s.label}</Badge>
                    </span>
                    <span className="tabular text-slate-600">
                      {titleCase(s.class)} · {money(s.price, booking.currency)}
                    </span>
                  </div>
                ))}
                <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-base font-bold">
                  <span>Total</span>
                  <span className="tabular">{money(booking.totalAmount, booking.currency)}</span>
                </div>
              </div>
            </JourneyCard>
          ) : (
            <Skeleton className="h-64" />
          )}
        </div>
      </div>
    </div>
  );
}
