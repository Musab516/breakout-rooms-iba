const test = require('node:test');
const assert = require('node:assert/strict');
const { ROOMS, seedIbaRooms } = require('../scripts/seed-iba-rooms');

test('IBA room inventory seed describes 19 unique active inventory IDs', () => {
  assert.equal(ROOMS.length, 19);
  assert.equal(new Set(ROOMS.map(room => room.id)).size, 19);
  assert.equal(ROOMS.filter(room => room.location.includes('Main Campus · Abdul Razzak Tabba Building')).length, 2);
  assert.equal(ROOMS.filter(room => room.location.includes('Adamjee Academic Center')).length, 9);
  assert.equal(ROOMS.filter(room => room.location.includes('Aman Tower (CEE)')).length, 8);
  assert.ok(ROOMS.every(room => room.capacity > 0 && room.start < room.end));
});

test('IBA room inventory seed preserves existing rows and only adds missing IDs', async () => {
  const statements = [];
  const pool = { query: async (sql, values) => {
    statements.push({ sql, values });
    return { rowCount: values[0] === 'room_01' ? 0 : 1 };
  } };

  const result = await seedIbaRooms(pool);
  assert.deepEqual(result, { total: 19, inserted: 18 });
  assert.equal(statements.length, 19);
  assert.ok(statements.every(({ sql }) => /ON CONFLICT \(id\) DO NOTHING/.test(sql)));
});
