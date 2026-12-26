import { useQuery } from '@tanstack/react-query';
import { PageHeader } from '@/components/Shell';
import { Badge, Card } from '@/components/ui/card';
import { api } from '@/lib/api';
import { dateTime } from '@/lib/format';

interface Notification {
  id: string;
  eventType: string;
  recipient: string;
  subject: string;
  status: 'SENT' | 'FAILED' | 'SKIPPED';
  error: string | null;
  createdAt: string;
}

export function EmailsPage() {
  const { data } = useQuery({ queryKey: ['notifications'], queryFn: () => api<Notification[]>('/notifications'), refetchInterval: 15_000 });
  return (
    <>
      <PageHeader
        title="Emails"
        subtitle="The last 100 emails sent to passengers. In local development they are caught by Mailpit at localhost:8025."
      />
      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-5 py-3 font-semibold">Sent</th>
              <th className="px-3 py-3 font-semibold">To</th>
              <th className="px-3 py-3 font-semibold">Subject</th>
              <th className="hidden px-3 py-3 font-semibold lg:table-cell">Event</th>
              <th className="px-5 py-3 text-right font-semibold">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data?.map((n) => (
              <tr key={n.id}>
                <td className="whitespace-nowrap px-5 py-3 text-slate-500">{dateTime(n.createdAt)}</td>
                <td className="px-3 py-3">{n.recipient}</td>
                <td className="px-3 py-3 font-medium">{n.subject}</td>
                <td className="hidden px-3 py-3 font-mono text-xs text-slate-500 lg:table-cell">{n.eventType}</td>
                <td className="px-5 py-3 text-right">
                  <Badge tone={n.status === 'SENT' ? 'green' : n.status === 'FAILED' ? 'red' : 'slate'} title={n.error ?? undefined}>
                    {n.status.toLowerCase()}
                  </Badge>
                </td>
              </tr>
            ))}
            {data?.length === 0 && (
              <tr>
                <td colSpan={5} className="py-16 text-center text-slate-500">
                  No emails yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>
    </>
  );
}
