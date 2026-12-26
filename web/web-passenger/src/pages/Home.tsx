import { useQuery } from '@tanstack/react-query';
import { ArrowLeftRight, ArrowRight, BellRing, CalendarDays, QrCode, Radio, Search, ShieldCheck } from 'lucide-react';
import * as React from 'react';
import { Link, useNavigate } from 'react-router';
import { StationSelect } from '@/components/StationSelect';
import { TrainMap } from '@/components/TrainMap';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { api } from '@/lib/api';
import { isoDate } from '@/lib/format';
import type { Station } from '@/lib/types';
import { useLiveTrains } from '@/lib/useLiveTrains';

const popular = [
  { from: 'ACC', to: 'KSI', label: 'Accra → Kumasi' },
  { from: 'TKD', to: 'KSI', label: 'Takoradi → Kumasi' },
  { from: 'ACC', to: 'TMA', label: 'Accra → Tema' },
  { from: 'KSI', to: 'ACC', label: 'Kumasi → Accra' },
];

export function Home() {
  const navigate = useNavigate();
  const { data: stations = [] } = useQuery({ queryKey: ['stations'], queryFn: () => api<Station[]>('/stations') });
  const [from, setFrom] = React.useState('ACC');
  const [to, setTo] = React.useState('KSI');
  const [date, setDate] = React.useState(isoDate());
  const { trains } = useLiveTrains();
  const running = trains.filter((t) => t.status !== 'ARRIVED');

  const search = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (from && to) navigate(`/search?from=${from}&to=${to}&date=${date}`);
  };

  return (
    <>
      <section className="relative overflow-hidden bg-brand-800 pb-28 pt-12 sm:pt-16">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{ backgroundImage: 'repeating-linear-gradient(115deg, #fff 0 2px, transparent 2px 22px)' }}
        />
        <div className="pointer-events-none absolute -right-40 -top-40 h-[480px] w-[480px] rounded-full bg-gold-500/20 blur-3xl" />
        <div className="relative mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-2xl animate-fade-up">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-brand-100 ring-1 ring-white/15">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-gold-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-gold-400" />
              </span>
              {running.length > 0 ? `${running.length} trains running right now` : 'Live tracking on every route'}
            </span>
            <h1 className="mt-5 text-4xl font-bold leading-[1.1] tracking-tight text-white sm:text-5xl">
              Your seat on the train,
              <br />
              <span className="text-gold-400">booked in a minute.</span>
            </h1>
            <p className="mt-4 text-lg text-brand-100/90">
              Pick your exact seat, pay with card or mobile money, and board with a QR code. Then watch your train move live on the map.
            </p>
          </div>
        </div>
      </section>

      <div className="relative mx-auto -mt-20 max-w-6xl px-4 sm:px-6">
        <Card className="animate-fade-up p-4 shadow-lift sm:p-5">
          <form onSubmit={search} className="flex flex-col gap-3 lg:flex-row lg:items-stretch">
            <div className="relative flex flex-1 flex-col gap-3 sm:flex-row">
              <StationSelect label="From" value={from} onChange={setFrom} stations={stations} exclude={to} />
              <button
                type="button"
                onClick={() => {
                  setFrom(to);
                  setTo(from);
                }}
                className="absolute left-1/2 top-1/2 z-10 grid h-9 w-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white text-brand-700 shadow-card ring-1 ring-slate-200 transition hover:rotate-180 hover:bg-brand-50"
                aria-label="Swap stations"
              >
                <ArrowLeftRight className="h-4 w-4" />
              </button>
              <StationSelect label="To" value={to} onChange={setTo} stations={stations} exclude={from} />
            </div>
            <label className="block rounded-xl bg-slate-50 px-4 pb-2.5 pt-2 ring-1 ring-slate-200 transition focus-within:bg-white focus-within:ring-2 focus-within:ring-brand-500 hover:ring-slate-300 lg:w-52">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Date</span>
              <div className="flex items-center gap-2">
                <CalendarDays className="h-4 w-4 text-brand-600" />
                <input
                  type="date"
                  value={date}
                  min={isoDate()}
                  max={isoDate(13)}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full bg-transparent py-0.5 text-[15px] font-semibold focus:outline-none"
                />
              </div>
            </label>
            <Button type="submit" size="lg" className="h-auto min-h-14 lg:px-8">
              <Search className="h-5 w-5" /> Find trains
            </Button>
          </form>
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
            <span className="text-xs font-medium text-slate-500">Popular:</span>
            {popular.map((p) => (
              <button
                type="button"
                key={p.label}
                onClick={() => navigate(`/search?from=${p.from}&to=${p.to}&date=${date}`)}
                className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700 transition hover:bg-brand-50 hover:text-brand-800"
              >
                {p.label}
              </button>
            ))}
          </div>
        </Card>
      </div>

      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="grid gap-6 lg:grid-cols-5">
          <Card className="overflow-hidden lg:col-span-3">
            <div className="flex items-center justify-between px-5 py-4">
              <div>
                <h2 className="flex items-center gap-2 font-semibold">
                  <Radio className="h-4 w-4 text-brand-600" /> Live network
                </h2>
                <p className="text-sm text-slate-500">Positions update every few seconds.</p>
              </div>
              <Link to="/track" className="flex items-center gap-1 text-sm font-semibold text-brand-700 hover:text-brand-900">
                Open map <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
            <TrainMap trains={running} className="h-80 w-full" onSelect={(id) => navigate(`/track/${id}`)} />
          </Card>
          <div className="grid gap-4 lg:col-span-2">
            {[
              {
                icon: QrCode,
                title: 'Tickets on your phone',
                text: 'Each passenger gets a signed QR code. Staff scan it at the gate in a second.',
              },
              { icon: BellRing, title: 'Delay alerts', text: 'If your train runs late, we email you with the new arrival time.' },
              {
                icon: ShieldCheck,
                title: 'Free cancellation',
                text: 'Cancel before departure and get a full refund to your card or wallet.',
              },
            ].map((f) => (
              <Card key={f.title} className="flex gap-4 p-5">
                <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gold-500/15 text-gold-600">
                  <f.icon className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-semibold">{f.title}</h3>
                  <p className="mt-0.5 text-sm text-slate-500">{f.text}</p>
                </div>
              </Card>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
