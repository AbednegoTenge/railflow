import 'reflect-metadata';
import { closeDb, query, queryOne, tx } from './platform/db';
import { logger } from './platform/logger';
import { RouteInput, TIMEZONE, insertRoute, insertTrain } from './catalog.repo';

// Demo network loosely based on Ghana's rail corridors. Coordinates are real city locations.
const stations = [
  { code: 'ACC', name: 'Accra Central', city: 'Accra', region: 'Greater Accra', lat: 5.5502, lng: -0.2174 },
  { code: 'ACH', name: 'Achimota', city: 'Accra', region: 'Greater Accra', lat: 5.6145, lng: -0.229 },
  { code: 'BAT', name: 'Baatsona', city: 'Accra', region: 'Greater Accra', lat: 5.637, lng: -0.13 },
  { code: 'TMA', name: 'Tema Harbour', city: 'Tema', region: 'Greater Accra', lat: 5.6698, lng: -0.0166 },
  { code: 'NSW', name: 'Nsawam', city: 'Nsawam', region: 'Eastern', lat: 5.8089, lng: -0.3503 },
  { code: 'KFD', name: 'Koforidua', city: 'Koforidua', region: 'Eastern', lat: 6.0941, lng: -0.2591 },
  { code: 'NKW', name: 'Nkawkaw', city: 'Nkawkaw', region: 'Eastern', lat: 6.5507, lng: -0.7667 },
  { code: 'KSI', name: 'Kumasi', city: 'Kumasi', region: 'Ashanti', lat: 6.6885, lng: -1.6244 },
  { code: 'OBU', name: 'Obuasi', city: 'Obuasi', region: 'Ashanti', lat: 6.202, lng: -1.664 },
  { code: 'DNK', name: 'Dunkwa-on-Offin', city: 'Dunkwa', region: 'Central', lat: 5.959, lng: -1.78 },
  { code: 'TWA', name: 'Tarkwa', city: 'Tarkwa', region: 'Western', lat: 5.3018, lng: -1.993 },
  { code: 'TKD', name: 'Takoradi', city: 'Sekondi-Takoradi', region: 'Western', lat: 4.8845, lng: -1.7554 },
];

const intercityFares: RouteInput['fares'] = [
  { class: 'FIRST', baseFare: 20, pricePerKm: 1.0 },
  { class: 'BUSINESS', baseFare: 10, pricePerKm: 0.6 },
  { class: 'ECONOMY', baseFare: 5, pricePerKm: 0.35 },
];
const suburbanFares: RouteInput['fares'] = [
  { class: 'BUSINESS', baseFare: 6, pricePerKm: 0.5 },
  { class: 'ECONOMY', baseFare: 3, pricePerKm: 0.3 },
];

type Stop = [code: string, minutes: number, km: number];
const corridors: { code: string; name: string; stops: Stop[]; fares: RouteInput['fares'] }[] = [
  {
    code: 'ACC-KSI',
    name: 'Accra to Kumasi Express',
    fares: intercityFares,
    stops: [
      ['ACC', 0, 0],
      ['ACH', 12, 8],
      ['NSW', 40, 35],
      ['KFD', 85, 82],
      ['NKW', 160, 168],
      ['KSI', 250, 270],
    ],
  },
  {
    code: 'TKD-KSI',
    name: 'Takoradi to Kumasi Western Line',
    fares: intercityFares,
    stops: [
      ['TKD', 0, 0],
      ['TWA', 70, 60],
      ['DNK', 150, 140],
      ['OBU', 190, 175],
      ['KSI', 260, 242],
    ],
  },
  {
    code: 'ACC-TMA',
    name: 'Accra to Tema Suburban',
    fares: suburbanFares,
    stops: [
      ['ACC', 0, 0],
      ['BAT', 18, 15],
      ['TMA', 35, 30],
    ],
  },
];

/** Builds the reverse direction of a corridor with the same running times. */
function reverse(c: (typeof corridors)[number]) {
  const total = c.stops[c.stops.length - 1];
  const [a, b] = c.code.split('-');
  return {
    code: `${b}-${a}`,
    name: c.name.replace(/(\w+) to (\w+)/, '$2 to $1'),
    fares: c.fares,
    stops: [...c.stops].reverse().map(([code, m, km]) => [code, total[1] - m, total[2] - km] as Stop),
  };
}

const intercityTrain = (code: string, name: string) => ({
  code,
  name,
  coaches: [
    { code: 'A', class: 'FIRST' as const, rows: 6, seatsPerRow: 3 },
    { code: 'B', class: 'BUSINESS' as const, rows: 8, seatsPerRow: 4 },
    { code: 'C', class: 'ECONOMY' as const, rows: 10, seatsPerRow: 4 },
    { code: 'D', class: 'ECONOMY' as const, rows: 10, seatsPerRow: 4 },
  ],
});
const suburbanTrain = (code: string, name: string) => ({
  code,
  name,
  coaches: [
    { code: 'A', class: 'BUSINESS' as const, rows: 6, seatsPerRow: 4 },
    { code: 'B', class: 'ECONOMY' as const, rows: 12, seatsPerRow: 4 },
    { code: 'C', class: 'ECONOMY' as const, rows: 12, seatsPerRow: 4 },
  ],
});

const trains = [
  intercityTrain('IC-101', 'Golden Stool'),
  intercityTrain('IC-102', 'Black Star'),
  intercityTrain('IC-201', 'Western Gold'),
  intercityTrain('IC-202', 'Ankobra'),
  suburbanTrain('SB-301', 'Harbour Link 1'),
  suburbanTrain('SB-302', 'Harbour Link 2'),
];

// route code -> [train code, departure times]
const timetable: Record<string, [string, string[]]> = {
  'ACC-KSI': ['IC-101', ['06:00', '13:30']],
  'KSI-ACC': ['IC-102', ['06:30', '14:00']],
  'TKD-KSI': ['IC-201', ['07:00', '15:00']],
  'KSI-TKD': ['IC-202', ['07:30', '15:30']],
  'ACC-TMA': ['SB-301', ['06:00', '07:00', '08:00', '10:00', '12:00', '14:00', '16:00', '17:00', '18:00', '20:00']],
  'TMA-ACC': ['SB-302', ['06:30', '07:30', '08:30', '10:30', '12:30', '14:30', '16:30', '17:30', '18:30', '20:30']],
};

async function main() {
  const days = Number(process.env.SEED_DAYS ?? 14);
  const existing = await queryOne(`SELECT count(*)::int AS n FROM routes`);

  if (existing.n === 0) {
    await tx(async (c) => {
      for (const s of stations) {
        await c.query(`INSERT INTO stations (code, name, city, region, lat, lng) VALUES ($1, $2, $3, $4, $5, $6)`, [
          s.code,
          s.name,
          s.city,
          s.region,
          s.lat,
          s.lng,
        ]);
      }
      for (const corridor of corridors.flatMap((c) => [c, reverse(c)])) {
        await insertRoute(c, {
          code: corridor.code,
          name: corridor.name,
          fares: corridor.fares,
          stops: corridor.stops.map(([stationCode, minutesFromOrigin, kmFromOrigin]) => ({ stationCode, minutesFromOrigin, kmFromOrigin })),
        });
      }
      for (const t of trains) await insertTrain(c, t);
    });
    logger.info({ stations: stations.length, routes: corridors.length * 2, trains: trains.length }, 'seeded network');
  }

  // Timetable: from yesterday for `days` days. Safe to re-run; existing trips are skipped.
  let created = 0;
  for (const [routeCode, [trainCode, times]] of Object.entries(timetable)) {
    const rows = await query(
      `INSERT INTO trips (route_id, train_id, departure_at)
       SELECT r.id, t.id, (d::date + tm::time)::timestamp AT TIME ZONE $5
       FROM routes r, trains t,
            generate_series((now() AT TIME ZONE $5)::date - 1, (now() AT TIME ZONE $5)::date + $4::int, interval '1 day') AS d,
            unnest($3::text[]) AS tm
       WHERE r.code = $1 AND t.code = $2
       ON CONFLICT (route_id, departure_at) DO NOTHING RETURNING trips.id`,
      [routeCode, trainCode, times, days, TIMEZONE],
    );
    created += rows.length;
  }
  logger.info({ created, days }, 'seeded trips');
  await closeDb();
}

main().catch(async (err) => {
  logger.error({ err }, 'seed failed');
  await closeDb();
  process.exit(1);
});
