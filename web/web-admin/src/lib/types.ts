export type SeatClass = 'FIRST' | 'BUSINESS' | 'ECONOMY';

export interface Station {
  id: string;
  code: string;
  name: string;
  city: string;
  region?: string;
  lat: number;
  lng: number;
}

export interface SearchResult {
  tripId: string;
  status: 'SCHEDULED' | 'CANCELLED';
  delayMinutes: number;
  route: { id: string; code: string; name: string };
  train: { id: string; code: string; name: string };
  from: Station & { departureAt: string };
  to: Station & { arrivalAt: string };
  durationMinutes: number;
  currency: string;
  classes: { class: SeatClass; price: number; totalSeats: number }[];
}

export interface TripStop {
  seq: number;
  station: Station;
  minutesFromOrigin: number;
  kmFromOrigin: number;
  scheduledArrival: string;
  scheduledDeparture: string;
}

export interface Trip {
  id: string;
  status: string;
  delayMinutes: number;
  cancelReason: string | null;
  departureAt: string;
  arrivalAt: string;
  route: { id: string; code: string; name: string };
  train: { id: string; code: string; name: string };
  stops: TripStop[];
  fares: { class: SeatClass; baseFare: number; pricePerKm: number }[];
}

export interface SeatMap {
  tripId: string;
  coaches: {
    id: string;
    code: string;
    class: SeatClass;
    rows: number;
    seatsPerRow: number;
    seats: { id: string; label: string; row: number; col: number }[];
  }[];
}

export interface Booking {
  id: string;
  reference: string;
  tripId: string;
  routeName: string;
  trainName: string;
  from: { code: string; name: string; departureAt: string };
  to: { code: string; name: string; arrivalAt: string };
  status: 'PENDING_PAYMENT' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED';
  totalAmount: number;
  currency: string;
  expiresAt: string;
  lastPaymentError: string | null;
  cancelReason: string | null;
  createdAt: string;
  seats: { seatId: string; label: string; class: SeatClass; passengerName: string; price: number }[];
}

export interface Ticket {
  id: string;
  code: string;
  bookingId: string;
  bookingReference: string;
  tripId: string;
  seatLabel: string;
  seatClass: SeatClass;
  passengerName: string;
  routeName: string;
  trainName: string;
  from: { code: string; name: string; departureAt: string };
  to: { code: string; name: string; arrivalAt: string };
  status: 'VALID' | 'USED' | 'VOID';
  usedAt: string | null;
  qrPayload: string;
  qrDataUrl: string;
}

export interface TrainState {
  tripId: string;
  trainCode: string;
  trainName: string;
  routeCode: string;
  routeName: string;
  lat: number;
  lng: number;
  speedKmh: number;
  heading: number;
  status: 'NOT_DEPARTED' | 'AT_STATION' | 'RUNNING' | 'ARRIVED';
  progress: number;
  previousStop?: { code: string; name: string };
  nextStop?: { code: string; name: string; scheduledArrival?: string; eta?: string };
  origin: { code: string; name: string };
  destination: { code: string; name: string; scheduledArrival?: string; eta?: string };
  delayMinutes: number;
  recordedAt: string;
}

export type ValidationResult = 'VALID' | 'ALREADY_USED' | 'WRONG_TRIP' | 'CANCELLED' | 'NOT_FOUND' | 'INVALID_SIGNATURE' | 'TRAIN_DEPARTED';

export interface ManifestTicket {
  id: string;
  code: string;
  bookingReference: string;
  seatLabel: string;
  seatClass: SeatClass;
  passengerName: string;
  from: { code: string; name: string; departureAt: string };
  to: { code: string; name: string; arrivalAt: string };
  status: 'VALID' | 'USED' | 'VOID';
  usedAt: string | null;
}

export interface Manifest {
  tripId: string;
  total: number;
  boarded: number;
  tickets: ManifestTicket[];
}
