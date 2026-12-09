// Adds the 19-room inventory recorded in the current project database.
// Existing IDs are intentionally left untouched so admin edits are preserved.
const ROOMS = [
  { id: 'room_01', name: 'Breakout Room 1', location: 'Main Campus · Abdul Razzak Tabba Building', capacity: 8, start: '09:00', end: '20:00', facilities: ['Whiteboard', 'Screen'] },
  { id: 'room_02', name: 'Breakout Room 2', location: 'Main Campus · Abdul Razzak Tabba Building', capacity: 4, start: '09:00', end: '17:00', facilities: ['Whiteboard'] },
  ...Array.from({ length: 9 }, (_, i) => ({ id: `iba_aac_${String(i + 1).padStart(2, '0')}`, name: `Adamjee Breakout Room ${i + 1}`, location: 'Main Campus · Adamjee Academic Center', capacity: 10, start: '09:00', end: '17:00', facilities: ['Whiteboard'] })),
  ...Array.from({ length: 8 }, (_, i) => ({ id: `iba_cee_${String(i + 1).padStart(2, '0')}`, name: `Aman Tower CEE Breakout Room ${i + 1}`, location: 'City Campus · Aman Tower (CEE)', capacity: 12, start: '09:00', end: '17:00', facilities: [] }))
];

async function seedIbaRooms(pool) {
  let inserted = 0;
  for (const room of ROOMS) {
    const result = await pool.query(
      `INSERT INTO rooms (id, name, location, capacity, status, bookable_start, bookable_end, facilities)
       VALUES ($1,$2,$3,$4,'Active',$5,$6,$7)
       ON CONFLICT (id) DO NOTHING`,
      [room.id, room.name, room.location, room.capacity, room.start, room.end, room.facilities]
    );
    inserted += result.rowCount;
  }
  return { total: ROOMS.length, inserted };
}

module.exports = { seedIbaRooms, ROOMS };

if (require.main === module) {
  require('dotenv').config();
  const { pool } = require('../src/config/db');
  seedIbaRooms(pool)
    .then(({ total, inserted }) => console.log(`IBA inventory: ${inserted} new room(s) added; ${total} room IDs checked. Existing rows were preserved.`))
    .catch(err => { console.error(`Could not seed IBA rooms: ${err.message}`); process.exitCode = 1; })
    .finally(() => pool.end());
}
