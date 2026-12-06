// Seeds the three rooms D5 section 3.3 expects. Safe to run more than once.
const ROOMS = [
  { id: 'room_01', name: 'Breakout Room 1', location: 'Main Campus', capacity: 8, status: 'Active', start: '09:00', end: '20:00', facilities: ['Whiteboard', 'Screen'] },
  { id: 'room_02', name: 'Breakout Room 2', location: 'Main Campus', capacity: 4, status: 'Active', start: '09:00', end: '17:00', facilities: ['Whiteboard'] },
  { id: 'room_03', name: 'Breakout Room 3', location: 'City Campus', capacity: 6, status: 'Inactive', start: '09:00', end: '17:00', facilities: [] }
];

async function seedRooms(pool) {
  for (const r of ROOMS) {
    await pool.query(
      `INSERT INTO rooms (id, name, location, capacity, status, bookable_start, bookable_end, facilities)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, location=EXCLUDED.location, capacity=EXCLUDED.capacity,
         status=EXCLUDED.status, bookable_start=EXCLUDED.bookable_start, bookable_end=EXCLUDED.bookable_end,
         facilities=EXCLUDED.facilities, updated_at=NOW()`,
      [r.id, r.name, r.location, r.capacity, r.status, r.start, r.end, r.facilities]
    );
  }
  return ROOMS.length;
}

module.exports = { seedRooms, ROOMS };

if (require.main === module) {
  require('dotenv').config();
  const { pool } = require('../src/config/db');
  seedRooms(pool)
    .then(n => console.log(`Seeded ${n} rooms (Breakout Room 1-3).`))
    .catch(err => { console.error(`Could not seed rooms: ${err.message}`); process.exitCode = 1; })
    .finally(() => pool.end());
}
