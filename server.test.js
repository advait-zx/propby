import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'landconnect-test-'));
process.env.NODE_ENV = 'test';
process.env.LC_DATA_DIR = temp;
const { server } = await import('./server.js');
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

async function request(pathname, method = 'GET', data, cookie = '') {
  const res = await fetch(base + '/api' + pathname, { method, headers: { 'content-type': 'application/json', cookie }, body: data === undefined ? undefined : JSON.stringify(data) });
  return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] || '' };
}

test('roles, listings, private rooms, messaging, and call signaling', async () => {
  try {
    const page = await fetch(base + '/');
    assert.equal(page.status, 200);
    assert.match(await page.text(), /LandConnect/);
    const seller = await request('/register', 'POST', { name: 'Sita Seller', email: 'sita@example.com', password: 'password123', role: 'seller' });
    const buyer = await request('/register', 'POST', { name: 'Bina Buyer', email: 'bina@example.com', password: 'password123', role: 'buyer' });
    const outsider = await request('/register', 'POST', { name: 'Other User', email: 'other@example.com', password: 'password123', role: 'buyer' });
    assert.equal(seller.status, 200);
    assert.equal(buyer.status, 200);
    assert.equal((await request('/listings', 'POST', {}, buyer.cookie)).status, 403);
    const property = { title: 'Farm land', description: 'Road access', price: 500000, area: 2.5, location: 'Mysuru', lat: 12.2958, lng: 76.6394 };
    const listing = await request('/listings', 'POST', property, seller.cookie);
    assert.equal(listing.status, 201);
    assert.equal((await request('/listings', 'PUT', property, buyer.cookie)).status, 404);
    assert.equal((await request(`/listings/${listing.data.id}`, 'PUT', property, buyer.cookie)).status, 403);
    const room = await request('/rooms', 'POST', { listingId: listing.data.id }, buyer.cookie);
    assert.equal(room.status, 200);
    assert.equal(room.data.peer.name, 'Sita Seller');
    assert.equal((await request(`/rooms/${room.data.id}/messages`, 'GET', undefined, outsider.cookie)).status, 403);
    const message = await request(`/rooms/${room.data.id}/messages`, 'POST', { text: 'Is it available?' }, buyer.cookie);
    assert.equal(message.status, 201);
    assert.equal((await request(`/rooms/${room.data.id}/messages`, 'GET', undefined, seller.cookie)).data[0].text, 'Is it available?');
    assert.equal((await request(`/rooms/${room.data.id}/signal`, 'POST', { type: 'invite', callId: 'test-call', mode: 'video' }, outsider.cookie)).status, 403);
    const controller = new AbortController();
    const stream = await fetch(base + '/api/events', { headers: { cookie: seller.cookie }, signal: controller.signal });
    assert.equal(stream.status, 200);
    const reader = stream.body.getReader();
    await reader.read(); // initial connected comment
    assert.equal((await request(`/rooms/${room.data.id}/signal`, 'POST', { type: 'invite', callId: 'test-call', mode: 'video' }, buyer.cookie)).status, 200);
    const event = new TextDecoder().decode((await reader.read()).value);
    assert.match(event, /event: signal/);
    assert.match(event, /"type":"invite"/);
    controller.abort();
    assert.equal((await request('/login', 'POST', { email: 'sita@example.com', password: 'wrongpass' })).status, 401);
    assert.equal((await request('/me', 'GET', undefined, seller.cookie)).data.name, 'Sita Seller');
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
