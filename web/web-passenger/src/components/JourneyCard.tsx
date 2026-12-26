import { TrainFront } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { day, duration, time } from '@/lib/format';

export function JourneyCard({
  trainName,
  routeName,
  from,
  to,
  reference,
  children,
}: {
  trainName: string;
  routeName: string;
  from: { code: string; name: string; departureAt: string };
  to: { code: string; name: string; arrivalAt: string };
  reference?: string;
  children?: React.ReactNode;
}) {
  const mins = Math.round((new Date(to.arrivalAt).getTime() - new Date(from.departureAt).getTime()) / 60000);
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between bg-brand-800 px-5 py-3 text-sm text-brand-100">
        <span className="flex items-center gap-2 font-medium">
          <TrainFront className="h-4 w-4 text-gold-400" /> {trainName}
        </span>
        {reference && <span className="font-mono font-semibold tracking-wide text-white">{reference}</span>}
      </div>
      <div className="p-5">
        <div className="text-xs font-medium uppercase tracking-wider text-slate-500">
          {day(from.departureAt)} · {routeName}
        </div>
        <div className="mt-3 flex items-center gap-4">
          <div>
            <div className="tabular text-2xl font-bold">{time(from.departureAt)}</div>
            <div className="text-sm text-slate-600">{from.name}</div>
          </div>
          <div className="flex flex-1 flex-col items-center text-xs text-slate-500">
            {duration(mins)}
            <div className="my-1 h-px w-full bg-gradient-to-r from-brand-200 via-brand-500 to-brand-200" />
          </div>
          <div className="text-right">
            <div className="tabular text-2xl font-bold">{time(to.arrivalAt)}</div>
            <div className="text-sm text-slate-600">{to.name}</div>
          </div>
        </div>
        {children}
      </div>
    </Card>
  );
}
