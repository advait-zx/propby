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

test('roles, listings, broker connections, private rooms, and call signaling', async () => {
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
    const broker = await request('/register', 'POST', { name: 'Bala Broker', email: 'bala@example.com', password: 'password123', role: 'broker' });
    assert.equal(broker.status, 200);
    assert.deepEqual((await request('/broker/buyers', 'GET', undefined, broker.cookie)).data, []);
    assert.equal((await request('/broker/buyers', 'GET', undefined, seller.cookie)).status, 403);
    assert.equal((await request('/rooms/direct', 'POST', { buyerId: buyer.data.id }, broker.cookie)).status, 404);
    assert.equal((await request('/me/discovery', 'POST', { discoverable: true }, seller.cookie)).status, 403);
    assert.equal((await request('/me/discovery', 'POST', { discoverable: true }, buyer.cookie)).data.discoverable, true);
    const buyers = await request('/broker/buyers', 'GET', undefined, broker.cookie);
    assert.deepEqual(buyers.data, [{ id: buyer.data.id, name: 'Bina Buyer', role: 'buyer' }]);
    const direct = await request('/rooms/direct', 'POST', { buyerId: buyer.data.id }, broker.cookie);
    assert.equal(direct.status, 200);
    assert.equal(direct.data.listing, null);
    assert.equal((await request(`/rooms/${direct.data.id}/messages`, 'POST', { text: 'I can help find land' }, broker.cookie)).status, 201);
    assert.equal((await request(`/rooms/${direct.data.id}/messages`, 'GET', undefined, buyer.cookie)).data[0].text, 'I can help find land');
    assert.equal((await request(`/rooms/${direct.data.id}/signal`, 'POST', { type: 'invite', callId: 'broker-call', mode: 'audio' }, broker.cookie)).status, 200);
    assert.equal((await request(`/rooms/${direct.data.id}/signal`, 'POST', { type: 'invite', callId: 'broker-call', mode: 'audio' }, outsider.cookie)).status, 403);
    assert.equal((await request('/me/discovery', 'POST', { discoverable: false }, buyer.cookie)).data.discoverable, false);
    assert.deepEqual((await request('/broker/buyers', 'GET', undefined, broker.cookie)).data, []);
    const representation = await request('/representation', 'POST', { listingId: listing.data.id }, broker.cookie);
    assert.equal(representation.status, 201);
    assert.equal((await request('/representation', 'POST', { listingId: listing.data.id }, broker.cookie)).status, 409);
    assert.equal((await request(`/representation/${representation.data.id}`, 'POST', { status: 'approved' }, broker.cookie)).status, 403);
    assert.equal((await request('/rooms', 'POST', { listingId: listing.data.id, contactId: broker.data.id }, buyer.cookie)).status, 403);
    assert.equal((await request(`/representation/${representation.data.id}`, 'POST', { status: 'approved' }, seller.cookie)).status, 200);
    const represented = (await request('/listings', 'GET', undefined, buyer.cookie)).data[0];
    assert.equal(represented.brokers[0].name, 'Bala Broker');
    const brokerRoom = await request('/rooms', 'POST', { listingId: listing.data.id, contactId: broker.data.id }, buyer.cookie);
    assert.equal(brokerRoom.status, 200);
    assert.equal(brokerRoom.data.peer.id, broker.data.id);
    assert.equal((await request(`/representation/${representation.data.id}`, 'DELETE', undefined, broker.cookie)).status, 200);
    assert.equal((await request('/listings', 'GET', undefined, buyer.cookie)).data[0].brokers.length, 0);
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
