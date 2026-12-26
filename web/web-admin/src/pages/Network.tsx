import * as Tabs from '@radix-ui/react-tabs';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/Shell';
import { Button } from '@/components/ui/button';
import { Badge, Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';
import { duration, money, titleCase } from '@/lib/format';
import type { SeatClass, Station } from '@/lib/types';

interface RouteRow {
  id: string;
  code: string;
  name: string;
  stops: { seq: number; stationCode: string; stationName: string; minutesFromOrigin: number; kmFromOrigin: number }[];
  fares: { class: SeatClass; baseFare: number; pricePerKm: number }[];
}
interface TrainRow {
  id: string;
  code: string;
  name: string;
  coaches: { id: string; code: string; class: SeatClass; rows: number; seatsPerRow: number; seats: number }[];
}
const err = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong');
const select = 'h-11 w-full rounded-xl bg-white px-3 text-sm ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-500';

export function NetworkPage() {
  const [tab, setTab] = React.useState('stations');
  const [adding, setAdding] = React.useState<string>();
  return (
    <>
      <PageHeader title="Network" subtitle="Stations, routes and rolling stock.">
        <Button onClick={() => setAdding(tab)}>
          <Plus className="h-4 w-4" /> Add {tab === 'stations' ? 'station' : tab === 'routes' ? 'route' : 'train'}
        </Button>
      </PageHeader>
      <Tabs.Root value={tab} onValueChange={setTab}>
        <Tabs.List className="mb-5 inline-flex gap-1 rounded-xl bg-slate-100 p-1">
          {['stations', 'routes', 'trains'].map((v) => (
            <Tabs.Trigger
              key={v}
              value={v}
              className="rounded-lg px-4 py-2 text-sm font-semibold capitalize text-slate-600 data-[state=active]:bg-white data-[state=active]:text-ink data-[state=active]:shadow-sm"
            >
              {v}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <Tabs.Content value="stations">
          <Stations />
        </Tabs.Content>
        <Tabs.Content value="routes">
          <RoutesList />
        </Tabs.Content>
        <Tabs.Content value="trains">
          <Trains />
        </Tabs.Content>
      </Tabs.Root>
      {adding === 'stations' && <AddStation onClose={() => setAdding(undefined)} />}
      {adding === 'routes' && <AddRoute onClose={() => setAdding(undefined)} />}
      {adding === 'trains' && <AddTrain onClose={() => setAdding(undefined)} />}
    </>
  );
}

function Stations() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['stations'], queryFn: () => api<Station[]>('/stations') });
  const del = useMutation({
    mutationFn: (id: string) => api(`/stations/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['stations'] }),
    onError: err,
  });
  return (
    <Card className="overflow-hidden">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-left text-xs uppercase tracking-wider text-slate-500">
          <tr>
            <th className="px-5 py-3 font-semibold">Code</th>
            <th className="px-3 py-3 font-semibold">Name</th>
            <th className="px-3 py-3 font-semibold">City</th>
            <th className="hidden px-3 py-3 font-semibold md:table-cell">Region</th>
            <th className="hidden px-3 py-3 font-semibold md:table-cell">Location</th>
            <th className="px-5 py-3" />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {data?.map((s) => (
            <tr key={s.id}>
              <td className="px-5 py-3">
                <Badge tone="green">{s.code}</Badge>
              </td>
              <td className="px-3 py-3 font-medium">{s.name}</td>
              <td className="px-3 py-3">{s.city}</td>
              <td className="hidden px-3 py-3 text-slate-600 md:table-cell">{s.region}</td>
              <td className="tabular hidden px-3 py-3 text-xs text-slate-500 md:table-cell">
                {s.lat.toFixed(4)}, {s.lng.toFixed(4)}
              </td>
              <td className="px-5 py-3 text-right">
                <button
                  type="button"
                  onClick={() => del.mutate(s.id)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                  aria-label={`Delete ${s.name}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function RoutesList() {
  const { data } = useQuery({ queryKey: ['routes'], queryFn: () => api<RouteRow[]>('/routes') });
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {data?.map((r) => {
        const last = r.stops[r.stops.length - 1];
        return (
          <Card key={r.id} className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-semibold">{r.name}</div>
                <div className="text-sm text-slate-500">
                  {last.kmFromOrigin} km · {duration(last.minutesFromOrigin)}
                </div>
              </div>
              <Badge>{r.code}</Badge>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-1.5 text-xs">
              {r.stops.map((s, i) => (
                <React.Fragment key={s.seq}>
                  {i > 0 && <span className="text-slate-300">—</span>}
                  <span className="rounded-md bg-slate-100 px-2 py-1 font-medium">{s.stationName}</span>
                </React.Fragment>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-4 border-t border-slate-100 pt-3 text-xs text-slate-600">
              {r.fares.map((f) => (
                <span key={f.class}>
                  <span className="font-semibold">{titleCase(f.class)}</span> {money(f.baseFare)} + {money(f.pricePerKm)}/km
                </span>
              ))}
            </div>
          </Card>
        );
      })}
    </div>
  );
}

function Trains() {
  const { data } = useQuery({ queryKey: ['trains'], queryFn: () => api<TrainRow[]>('/trains') });
  const tone = { FIRST: 'gold', BUSINESS: 'blue', ECONOMY: 'slate' } as const;
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {data?.map((t) => (
        <Card key={t.id} className="p-5">
          <div className="flex items-start justify-between">
            <div className="font-semibold">{t.name}</div>
            <Badge>{t.code}</Badge>
          </div>
          <div className="text-sm text-slate-500">
            {t.coaches.reduce((s, c) => s + c.seats, 0)} seats in {t.coaches.length} coaches
          </div>
          <div className="mt-4 flex gap-1">
            {t.coaches.map((c) => (
              <div key={c.id} className="flex-1 rounded-lg bg-slate-50 p-2 text-center ring-1 ring-slate-200">
                <div className="text-sm font-bold">{c.code}</div>
                <Badge tone={tone[c.class]} className="mt-1 px-1.5 text-[10px]">
                  {titleCase(c.class)}
                </Badge>
                <div className="mt-1 text-[11px] text-slate-500">{c.seats} seats</div>
              </div>
            ))}
          </div>
        </Card>
      ))}
    </div>
  );
}

function useCreate<T>(path: string, key: string, onClose: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: T) => api(path, { method: 'POST', json: body }),
    onSuccess: () => {
      toast.success('Saved');
      qc.invalidateQueries({ queryKey: [key] });
      onClose();
    },
    onError: err,
  });
}

function AddStation({ onClose }: { onClose: () => void }) {
  const [f, setF] = React.useState({ code: '', name: '', city: '', region: '', lat: '', lng: '' });
  const m = useCreate('/stations', 'stations', onClose);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="Add station">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate({ ...f, lat: Number(f.lat), lng: Number(f.lng), region: f.region || undefined });
        }}
      >
        <div className="grid grid-cols-3 gap-3">
          <Field label="Code">
            <Input
              value={f.code}
              onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })}
              required
              maxLength={6}
              placeholder="WNB"
            />
          </Field>
          <Field label="Name" className="col-span-2">
            <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="City">
            <Input value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} required />
          </Field>
          <Field label="Region">
            <Input value={f.region} onChange={(e) => setF({ ...f, region: e.target.value })} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Latitude">
            <Input value={f.lat} onChange={(e) => setF({ ...f, lat: e.target.value })} required inputMode="decimal" />
          </Field>
          <Field label="Longitude">
            <Input value={f.lng} onChange={(e) => setF({ ...f, lng: e.target.value })} required inputMode="decimal" />
          </Field>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={m.isPending}>
            Add station
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function AddRoute({ onClose }: { onClose: () => void }) {
  const { data: stations = [] } = useQuery({ queryKey: ['stations'], queryFn: () => api<Station[]>('/stations') });
  const [f, setF] = React.useState({ code: '', name: '' });
  const [stops, setStops] = React.useState([
    { stationCode: '', minutesFromOrigin: 0, kmFromOrigin: 0 },
    { stationCode: '', minutesFromOrigin: 30, kmFromOrigin: 25 },
  ]);
  const m = useCreate('/routes', 'routes', onClose);
  const set = (i: number, k: string, v: string) =>
    setStops(stops.map((s, j) => (j === i ? { ...s, [k]: k === 'stationCode' ? v : Number(v) } : s)));
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Add route"
      description="Stops in order, with running time and distance from the first stop. Default fares are applied."
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate({
            ...f,
            stops,
            fares: [
              { class: 'BUSINESS', baseFare: 10, pricePerKm: 0.6 },
              { class: 'ECONOMY', baseFare: 5, pricePerKm: 0.35 },
            ],
          });
        }}
      >
        <div className="grid grid-cols-3 gap-3">
          <Field label="Code">
            <Input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} required placeholder="ACC-WNB" />
          </Field>
          <Field label="Name" className="col-span-2">
            <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
          </Field>
        </div>
        {stops.map((s, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: rows are edited in place and have no id yet
          <div key={i} className="grid grid-cols-[1fr_80px_80px] gap-2">
            <select className={select} value={s.stationCode} onChange={(e) => set(i, 'stationCode', e.target.value)} required>
              <option value="">Stop {i + 1}…</option>
              {stations.map((st) => (
                <option key={st.code} value={st.code}>
                  {st.name}
                </option>
              ))}
            </select>
            <Input
              type="number"
              min={0}
              value={s.minutesFromOrigin}
              onChange={(e) => set(i, 'minutesFromOrigin', e.target.value)}
              title="Minutes"
            />
            <Input type="number" min={0} value={s.kmFromOrigin} onChange={(e) => set(i, 'kmFromOrigin', e.target.value)} title="Km" />
          </div>
        ))}
        <div className="flex justify-between text-xs text-slate-500">
          <button
            type="button"
            className="font-semibold text-brand-700"
            onClick={() => setStops([...stops, { stationCode: '', minutesFromOrigin: 0, kmFromOrigin: 0 }])}
          >
            + Add stop
          </button>
          <span>minutes · km</span>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={m.isPending}>
            Add route
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function AddTrain({ onClose }: { onClose: () => void }) {
  const [f, setF] = React.useState({ code: '', name: '' });
  const [coaches, setCoaches] = React.useState([
    { code: 'A', class: 'BUSINESS', rows: 8, seatsPerRow: 4 },
    { code: 'B', class: 'ECONOMY', rows: 10, seatsPerRow: 4 },
  ]);
  const m = useCreate('/trains', 'trains', onClose);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="Add train">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate({ ...f, coaches });
        }}
      >
        <div className="grid grid-cols-3 gap-3">
          <Field label="Code">
            <Input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} required placeholder="IC-301" />
          </Field>
          <Field label="Name" className="col-span-2">
            <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
          </Field>
        </div>
        {coaches.map((c, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: rows are edited in place and have no id yet
          <div key={i} className="grid grid-cols-[50px_1fr_70px_70px] gap-2">
            <Input
              value={c.code}
              onChange={(e) => setCoaches(coaches.map((x, j) => (j === i ? { ...x, code: e.target.value.toUpperCase() } : x)))}
            />
            <select
              className={select}
              value={c.class}
              onChange={(e) => setCoaches(coaches.map((x, j) => (j === i ? { ...x, class: e.target.value } : x)))}
            >
              {['FIRST', 'BUSINESS', 'ECONOMY'].map((v) => (
                <option key={v} value={v}>
                  {titleCase(v)}
                </option>
              ))}
            </select>
            <Input
              type="number"
              min={1}
              max={30}
              value={c.rows}
              title="Rows"
              onChange={(e) => setCoaches(coaches.map((x, j) => (j === i ? { ...x, rows: Number(e.target.value) } : x)))}
            />
            <Input
              type="number"
              min={1}
              max={6}
              value={c.seatsPerRow}
              title="Seats per row"
              onChange={(e) => setCoaches(coaches.map((x, j) => (j === i ? { ...x, seatsPerRow: Number(e.target.value) } : x)))}
            />
          </div>
        ))}
        <div className="flex justify-between text-xs text-slate-500">
          <button
            type="button"
            className="font-semibold text-brand-700"
            onClick={() =>
              setCoaches([...coaches, { code: String.fromCharCode(65 + coaches.length), class: 'ECONOMY', rows: 10, seatsPerRow: 4 }])
            }
          >
            + Add coach
          </button>
          <span>rows · seats per row</span>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={m.isPending}>
            Add train
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
