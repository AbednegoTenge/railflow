const TZ = 'Africa/Accra';

export const time = (d: string | Date) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(d));

export const day = (d: string | Date) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(d));

export const dateTime = (d: string | Date) => `${day(d)}, ${time(d)}`;

export const money = (amount: number, currency = 'GHS') =>
  new Intl.NumberFormat('en-GH', {
    style: 'currency',
    currency,
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);

export const duration = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h}h ${m.toString().padStart(2, '0')}m` : `${m} min`;
};

/** YYYY-MM-DD for "today + n days" in Accra time. */
export const isoDate = (offsetDays = 0) => {
  const d = new Date(Date.now() + offsetDays * 86400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
};

export const titleCase = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');
