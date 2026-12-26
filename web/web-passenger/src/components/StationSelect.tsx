import { MapPin } from 'lucide-react';
import type { Station } from '@/lib/types';

export function StationSelect({
  label,
  value,
  onChange,
  stations,
  exclude,
}: {
  label: string;
  value: string;
  onChange: (code: string) => void;
  stations: Station[];
  exclude?: string;
}) {
  return (
    <label className="group relative block flex-1 rounded-xl bg-slate-50 px-4 pb-2.5 pt-2 ring-1 ring-slate-200 transition focus-within:bg-white focus-within:ring-2 focus-within:ring-brand-500 hover:ring-slate-300">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</span>
      <div className="flex items-center gap-2">
        <MapPin className="h-4 w-4 shrink-0 text-brand-600" />
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full cursor-pointer appearance-none bg-transparent py-0.5 text-[15px] font-semibold text-ink focus:outline-none"
        >
          <option value="" disabled>
            Choose station
          </option>
          {stations
            .filter((s) => s.code !== exclude)
            .map((s) => (
              <option key={s.code} value={s.code}>
                {s.name} ({s.code})
              </option>
            ))}
        </select>
      </div>
    </label>
  );
}
