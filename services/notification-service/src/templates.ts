const TZ = process.env.TIMEZONE ?? 'Africa/Accra';
const APP_URL = process.env.WEB_PASSENGER_URL ?? 'http://localhost:3000';

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export const when = (iso: string | Date) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));

const money = (amount: number, currency: string) => new Intl.NumberFormat('en-GH', { style: 'currency', currency }).format(amount);

export interface Email {
  subject: string;
  html: string;
  text: string;
}

function layout(title: string, body: string, cta?: { label: string; url: string }): string {
  return `<!doctype html><html><body style="margin:0;background:#f4f6f8;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table width="560" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.08)">
<tr><td style="background:#0b3d2e;padding:20px 28px;color:#fff;font-size:18px;font-weight:700;letter-spacing:.3px">RailFlow</td></tr>
<tr><td style="padding:28px">
<h1 style="margin:0 0 16px;font-size:22px">${esc(title)}</h1>
${body}
${cta ? `<p style="margin:28px 0 0"><a href="${esc(cta.url)}" style="background:#0b3d2e;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600;display:inline-block">${esc(cta.label)}</a></p>` : ''}
</td></tr>
<tr><td style="padding:16px 28px;background:#f8fafc;color:#64748b;font-size:12px">You are receiving this because you have a RailFlow account. This is a demo system.</td></tr>
</table></td></tr></table></body></html>`;
}

const p = (s: string) => `<p style="margin:0 0 12px;line-height:1.55">${s}</p>`;

function journey(b: any): string {
  return `<table cellpadding="0" cellspacing="0" style="width:100%;margin:8px 0 16px;border:1px solid #e2e8f0;border-radius:10px">
<tr><td style="padding:14px 16px"><div style="font-size:12px;color:#64748b">From</div><div style="font-weight:600">${esc(b.from.name)}</div><div style="color:#334155">${esc(when(b.from.departureAt))}</div></td>
<td style="padding:14px 16px;text-align:right"><div style="font-size:12px;color:#64748b">To</div><div style="font-weight:600">${esc(b.to.name)}</div><div style="color:#334155">${esc(when(b.to.arrivalAt))}</div></td></tr>
<tr><td colspan="2" style="padding:0 16px 14px;color:#64748b;font-size:13px">${esc(b.trainName)} · ${esc(b.routeName)}${b.reference ? ` · Ref <b>${esc(b.reference)}</b>` : ''}</td></tr></table>`;
}

const firstName = (name?: string) => esc((name ?? 'there').split(' ')[0]);

export function welcome(d: { fullName: string }): Email {
  return {
    subject: 'Welcome to RailFlow',
    html: layout(
      `Welcome aboard, ${firstName(d.fullName)}`,
      p('Your account is ready. Search trains, pick your seat and keep your tickets on your phone.'),
      { label: 'Find a train', url: APP_URL },
    ),
    text: `Welcome to RailFlow, ${d.fullName}. Find a train at ${APP_URL}`,
  };
}

export function ticketsIssued(d: any): Email {
  const rows = d.tickets
    .map(
      (t: any) =>
        `<tr><td style="padding:8px 0;border-top:1px solid #f1f5f9">${esc(t.passengerName)}</td><td style="padding:8px 0;border-top:1px solid #f1f5f9">${esc(t.seatLabel)} · ${esc(t.seatClass.toLowerCase())}</td><td style="padding:8px 0;border-top:1px solid #f1f5f9;font-family:monospace">${esc(t.code)}</td></tr>`,
    )
    .join('');
  return {
    subject: `Your tickets: ${d.from.name} to ${d.to.name}, ${when(d.from.departureAt)}`,
    html: layout(
      'Your tickets are ready',
      p(`Hi ${firstName(d.userName)}, you're booked. Show the QR code in the app when boarding, or give staff the ticket code below.`) +
        journey(d) +
        `<table cellpadding="0" cellspacing="0" style="width:100%;font-size:14px"><tr style="color:#64748b;font-size:12px;text-align:left"><th>Passenger</th><th>Seat</th><th>Ticket code</th></tr>${rows}</table>` +
        p(`<br>Total paid: <b>${esc(money(d.totalAmount, d.currency))}</b>`),
      { label: 'View tickets', url: `${APP_URL}/bookings/${d.bookingId}` },
    ),
    text: `Booking ${d.reference} confirmed. ${d.from.name} ${when(d.from.departureAt)} to ${d.to.name}. Tickets: ${d.tickets.map((t: any) => `${t.passengerName} ${t.seatLabel} ${t.code}`).join(', ')}`,
  };
}

export function paymentFailed(d: any): Email {
  return {
    subject: `Payment didn't go through for booking ${d.reference ?? ''}`.trim(),
    html: layout(
      "Your payment didn't go through",
      p(`Hi ${firstName(d.userName)}, we couldn't take payment: <b>${esc(d.reason)}</b>.`) +
        p('Your seats are still held for a few minutes. You can try again with another card or mobile money.'),
      { label: 'Try again', url: `${APP_URL}/bookings/${d.bookingId}` },
    ),
    text: `Payment failed: ${d.reason}. Try again at ${APP_URL}/bookings/${d.bookingId}`,
  };
}

export function bookingExpired(d: any): Email {
  return {
    subject: `Booking ${d.reference} expired`,
    html: layout(
      'Your booking expired',
      p(`Hi ${firstName(d.userName)}, we didn't receive payment in time, so these seats have been released.`) + journey(d),
      { label: 'Book again', url: APP_URL },
    ),
    text: `Booking ${d.reference} expired because it was not paid in time.`,
  };
}

export function bookingCancelled(d: any): Email {
  const refund = d.refund
    ? p(`A refund of <b>${esc(money(d.totalAmount, d.currency))}</b> is on its way to your original payment method.`)
    : '';
  return {
    subject: `Booking ${d.reference} cancelled`,
    html: layout(
      'Your booking was cancelled',
      p(`Hi ${firstName(d.userName)}, booking <b>${esc(d.reference)}</b> has been cancelled. Reason: ${esc(d.cancelReason)}.`) +
        journey(d) +
        refund,
    ),
    text: `Booking ${d.reference} cancelled: ${d.cancelReason}.${d.refund ? ' A refund is on its way.' : ''}`,
  };
}

export function refunded(d: any, booking: any): Email {
  return {
    subject: `Refund issued for booking ${booking.reference}`,
    html: layout(
      'Your refund is on its way',
      p(
        `Hi ${firstName(booking.userName)}, we've refunded <b>${esc(money(d.amount, d.currency))}</b> for booking <b>${esc(booking.reference)}</b>. It can take a few days to show up.`,
      ) + journey(booking),
    ),
    text: `Refunded ${d.amount} ${d.currency} for booking ${booking.reference}.`,
  };
}

export function tripDelayed(d: any, passenger: any): Email {
  const eta = d.destinationEta ? p(`Expected arrival at your destination is now around <b>${esc(when(d.destinationEta))}</b>.`) : '';
  return {
    subject: `Delay: ${d.trainName} is running about ${d.delayMinutes} minutes late`,
    html: layout(
      `Your train is running ${d.delayMinutes} minutes late`,
      p(
        `Hi ${firstName(passenger.name)}, the ${esc(d.trainName)} (${esc(d.routeName)}) departing ${esc(when(d.departureAt))} is delayed by about <b>${esc(d.delayMinutes)} minutes</b>.`,
      ) +
        (d.reason ? p(`Reason: ${esc(d.reason)}.`) : '') +
        eta,
      { label: 'Track your train live', url: `${APP_URL}/track/${d.tripId}` },
    ),
    text: `${d.trainName} is about ${d.delayMinutes} minutes late. Track it at ${APP_URL}/track/${d.tripId}`,
  };
}
