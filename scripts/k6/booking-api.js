import http from 'k6/http';
import { check, sleep } from 'k6';

const base = (__ENV.API_BASE_URL || '').replace(/\/$/, '');
const token = __ENV.STUDENT_TOKEN || '';
const roomId = __ENV.ROOM_ID || '';
const enableWrites = __ENV.ENABLE_BOOKING_WRITES === 'true';

export const options = {
  stages: [
    { duration: '30s', target: 10 },
    { duration: '1m', target: 50 },
    { duration: '30s', target: 0 }
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{endpoint:rooms}': ['p(95)<2000'],
    'http_req_duration{endpoint:booking_read}': ['p(95)<2000'],
    'http_req_duration{endpoint:booking_write}': ['p(95)<3000']
  }
};

export default function () {
  if (!base || !token) throw new Error('Set API_BASE_URL and STUDENT_TOKEN for a dedicated staging account.');
  const headers = { Authorization: `Bearer ${token}` };
  const rooms = http.get(`${base}/rooms`, { headers, tags: { endpoint: 'rooms' } });
  check(rooms, { 'room list returns 200': r => r.status === 200 });

  const bookings = http.get(`${base}/bookings`, { headers, tags: { endpoint: 'booking_read' } });
  check(bookings, { 'booking list returns 200': r => r.status === 200 });

  // Optional write path. Use only a disposable staging database and a dedicated
  // student/room. Pending requests do not reserve the room; clean up after the run.
  if (enableWrites && roomId && __ITER === 0) {
    const date = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    const startHour = 9 + ((__VU - 1) % 6);
    const payload = JSON.stringify({
      roomId,
      date,
      startTime: `${String(startHour).padStart(2, '0')}:00`,
      endTime: `${String(startHour + 1).padStart(2, '0')}:00`,
      purpose: `Staging load check VU ${__VU}`,
      attendeeCount: 2
    });
    const created = http.post(`${base}/bookings`, payload, {
      headers: { ...headers, 'Content-Type': 'application/json' },
      tags: { endpoint: 'booking_write' }
    });
    check(created, { 'booking request accepted': r => r.status === 201 });
  }
  sleep(1);
}
