import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.LC_DATA_DIR || path.join(root, 'data');
const dataFile = path.join(dataDir, 'db.json');
const publicDir = path.join(root, 'public');
const port = Number(process.env.PORT || 3000);
const MAX_BODY = 2_000_000;
const sessions = new Map();
const subscribers = new Map();
let db = { users: [], listings: [], rooms: [], messages: [] };
let save;
if (process.env.DATABASE_URL) {
  // A single JSONB record preserves prototype data on hosts with ephemeral filesystems.
  const { Pool } = await import('pg');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
  await pool.query('CREATE TABLE IF NOT EXISTS app_state (key text PRIMARY KEY, data jsonb NOT NULL)');
  const existing = await pool.query("SELECT data FROM app_state WHERE key = 'main'");
  if (existing.rows.length) db = existing.rows[0].data;
  let pending = Promise.resolve();
  save = () => {
    const snapshot = JSON.stringify(db);
    pending = pending.catch(() => {}).then(() => pool.query("INSERT INTO app_state (key, data) VALUES ('main', $1::jsonb) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data", [snapshot]));
    return pending;
  };
} else {
  if (fs.existsSync(dataFile)) db = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  fs.mkdirSync(dataDir, { recursive: true });
  save = async () => {
    const tmp = dataFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, dataFile);
  };
}
db.representationRequests ||= [];
const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const json = (res, status, value) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(value));
};
const error = (res, status, message) => json(res, status, { error: message });
const publicUser = u => ({ id: u.id, name: u.name, role: u.role });
const meView = u => ({ ...publicUser(u), discoverable: u.role === 'buyer' && u.discoverable === true });
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(x => x.trim().split('=').map(decodeURIComponent)).filter(x => x.length === 2));
const auth = req => {
  const token = cookies(req).lc_session;
  const s = sessions.get(token);
  if (!s || s.expires < Date.now()) return null;
  return db.users.find(u => u.id === s.userId) || null;
};
const body = async req => {
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (text.length > MAX_BODY) throw new Error('Request too large');
  }
  try { return text ? JSON.parse(text) : {}; } catch { throw new Error('Invalid JSON'); }
};
const requireText = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max;
const emit = (userId, event, payload) => {
  for (const res of subscribers.get(userId) || []) res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
};
const roomFor = (roomId, userId) => db.rooms.find(r => r.id === roomId && r.memberIds.includes(userId));
const listingView = l => ({ ...l, owner: publicUser(db.users.find(u => u.id === l.ownerId)), brokers: db.representationRequests.filter(r => r.listingId === l.id && r.status === 'approved').map(r => db.users.find(u => u.id === r.brokerId)).filter(Boolean).map(publicUser) });
const roomView = (r, userId) => ({ ...r, listing: r.listingId ? listingView(db.listings.find(l => l.id === r.listingId)) : null, peer: publicUser(db.users.find(u => u.id === r.memberIds.find(m => m !== userId))) });
const staticTypes = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

export const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;
  const method = req.method;
  if (method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  try {
    if (pathname.startsWith('/api/') && !['GET', 'HEAD'].includes(method)) {
      const origin = req.headers.origin;
      if (origin && origin !== `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host}`) return error(res, 403, 'Invalid origin');
    }
    if (pathname === '/api/register' && method === 'POST') {
      const b = await body(req);
      if (!requireText(b.name, 80) || !requireText(b.email, 200) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.email) || !requireText(b.password, 200) || b.password.length < 8 || !['buyer', 'seller', 'broker'].includes(b.role)) return error(res, 400, 'Enter a name, valid email, password of at least 8 characters, and role');
      if (db.users.some(u => u.email === b.email.toLowerCase())) return error(res, 409, 'Email already registered');
      const salt = crypto.randomBytes(16).toString('hex');
      const user = { id: id(), name: b.name.trim(), email: b.email.toLowerCase(), role: b.role, salt, hash: crypto.scryptSync(b.password, salt, 64).toString('hex') };
      db.users.push(user); await save();
      return login(res, user, req);
    }
    if (pathname === '/api/login' && method === 'POST') {
      const b = await body(req);
      const user = db.users.find(u => u.email === String(b.email || '').toLowerCase());
      if (!user || typeof b.password !== 'string') return error(res, 401, 'Invalid email or password');
      const hash = crypto.scryptSync(b.password, user.salt, 64);
      if (!crypto.timingSafeEqual(hash, Buffer.from(user.hash, 'hex'))) return error(res, 401, 'Invalid email or password');
      return login(res, user, req);
    }
    if (pathname === '/api/logout' && method === 'POST') {
      sessions.delete(cookies(req).lc_session);
      res.setHeader('set-cookie', 'lc_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
      return json(res, 200, { ok: true });
    }
    if (pathname === '/api/me' && method === 'GET') {
      const user = auth(req); return user ? json(res, 200, meView(user)) : error(res, 401, 'Sign in required');
    }
    if (pathname === '/api/events' && method === 'GET') {
      const user = auth(req); if (!user) return error(res, 401, 'Sign in required');
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', 'connection': 'keep-alive', 'x-accel-buffering': 'no' });
      res.write(': connected\n\n');
      if (!subscribers.has(user.id)) subscribers.set(user.id, new Set());
      subscribers.get(user.id).add(res);
      const heartbeat = setInterval(() => res.write(': heartbeat\n\n'), 25000);
      req.on('close', () => { clearInterval(heartbeat); subscribers.get(user.id)?.delete(res); });
      return;
    }
    if (pathname.startsWith('/api/')) {
      const user = auth(req); if (!user) return error(res, 401, 'Sign in required');
      if (pathname === '/api/me/discovery' && method === 'POST') {
        if (user.role !== 'buyer') return error(res, 403, 'Only buyers can change broker discovery');
        const b = await body(req);
        if (typeof b.discoverable !== 'boolean') return error(res, 400, 'Choose whether brokers can find you');
        user.discoverable = b.discoverable; await save();
        for (const broker of db.users.filter(u => u.role === 'broker')) emit(broker.id, 'discovery', {});
        return json(res, 200, meView(user));
      }
      if (pathname === '/api/broker/buyers' && method === 'GET') {
        if (user.role !== 'broker') return error(res, 403, 'Broker access only');
        return json(res, 200, db.users.filter(u => u.role === 'buyer' && u.discoverable === true).map(publicUser));
      }
      if (pathname === '/api/representation' && method === 'GET') {
        if (user.role === 'buyer') return error(res, 403, 'Seller or broker access only');
        const visible = db.representationRequests.filter(r => user.role === 'broker' ? r.brokerId === user.id : db.listings.some(l => l.id === r.listingId && l.ownerId === user.id));
        return json(res, 200, visible.map(r => ({ ...r, broker: publicUser(db.users.find(u => u.id === r.brokerId)), listing: listingView(db.listings.find(l => l.id === r.listingId)) })));
      }
      if (pathname === '/api/representation' && method === 'POST') {
        if (user.role !== 'broker') return error(res, 403, 'Broker access only');
        const b = await body(req); const listing = db.listings.find(l => l.id === b.listingId);
        if (!listing || db.users.find(u => u.id === listing.ownerId)?.role !== 'seller') return error(res, 404, 'Seller listing not found');
        if (db.representationRequests.some(r => r.listingId === listing.id && r.brokerId === user.id && ['pending', 'approved'].includes(r.status))) return error(res, 409, 'Request already exists');
        const request = { id: id(), listingId: listing.id, brokerId: user.id, status: 'pending', createdAt: now() };
        db.representationRequests.push(request); await save(); emit(listing.ownerId, 'representation', { listingId: listing.id });
        return json(res, 201, request);
      }
      const representationMatch = pathname.match(/^\/api\/representation\/([^/]+)$/);
      if (representationMatch && method === 'POST') {
        const request = db.representationRequests.find(r => r.id === representationMatch[1]);
        const listing = request && db.listings.find(l => l.id === request.listingId);
        if (!listing) return error(res, 404, 'Request not found');
        if (user.role !== 'seller' || listing.ownerId !== user.id) return error(res, 403, 'Only the seller can respond');
        if (request.status !== 'pending') return error(res, 409, 'Request already handled');
        const b = await body(req); if (!['approved', 'rejected'].includes(b.status)) return error(res, 400, 'Choose approve or reject');
        request.status = b.status; await save(); emit(request.brokerId, 'representation', { listingId: listing.id });
        return json(res, 200, request);
      }
      if (representationMatch && method === 'DELETE') {
        const request = db.representationRequests.find(r => r.id === representationMatch[1]);
        const listing = request && db.listings.find(l => l.id === request.listingId);
        if (!listing) return error(res, 404, 'Request not found');
        if (user.id !== request.brokerId && user.id !== listing.ownerId) return error(res, 403, 'Request access denied');
        db.representationRequests = db.representationRequests.filter(r => r.id !== request.id); await save();
        emit(user.id === request.brokerId ? listing.ownerId : request.brokerId, 'representation', { listingId: listing.id });
        return json(res, 200, { ok: true });
      }
      if (pathname === '/api/listings' && method === 'GET') return json(res, 200, db.listings.map(listingView).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      if (pathname === '/api/listings' && method === 'POST') {
        if (user.role === 'buyer') return error(res, 403, 'Only sellers and brokers can publish');
        const b = await body(req);
        const validation = validateListing(b); if (validation) return error(res, 400, validation);
        const listing = { id: id(), ownerId: user.id, title: b.title.trim(), description: b.description.trim(), price: Number(b.price), area: Number(b.area), location: b.location.trim(), lat: Number(b.lat), lng: Number(b.lng), image: b.image || '', createdAt: now() };
        db.listings.push(listing); await save(); return json(res, 201, listingView(listing));
      }
      const listingMatch = pathname.match(/^\/api\/listings\/([^/]+)$/);
      if (listingMatch && ['PUT', 'DELETE'].includes(method)) {
        const listing = db.listings.find(l => l.id === listingMatch[1]);
        if (!listing) return error(res, 404, 'Listing not found');
        if (listing.ownerId !== user.id) return error(res, 403, 'You can manage only your listings');
        if (method === 'DELETE') { db.listings = db.listings.filter(l => l.id !== listing.id); db.representationRequests = db.representationRequests.filter(r => r.listingId !== listing.id); await save(); return json(res, 200, { ok: true }); }
        const b = await body(req); const validation = validateListing(b); if (validation) return error(res, 400, validation);
        Object.assign(listing, { title: b.title.trim(), description: b.description.trim(), price: Number(b.price), area: Number(b.area), location: b.location.trim(), lat: Number(b.lat), lng: Number(b.lng), image: b.image || '' });
        await save(); return json(res, 200, listingView(listing));
      }
      if (pathname === '/api/rooms' && method === 'GET') return json(res, 200, db.rooms.filter(r => r.memberIds.includes(user.id) && (!r.listingId || db.listings.some(l => l.id === r.listingId))).map(r => roomView(r, user.id)));
      if (pathname === '/api/rooms' && method === 'POST') {
        const b = await body(req); const listing = db.listings.find(l => l.id === b.listingId);
        if (!listing) return error(res, 404, 'Listing not found');
        const contactId = b.contactId || listing.ownerId;
        if (contactId !== listing.ownerId && !db.representationRequests.some(r => r.listingId === listing.id && r.brokerId === contactId && r.status === 'approved')) return error(res, 403, 'Broker is not approved for this listing');
        if (contactId === user.id) return error(res, 400, 'This is your listing');
        let room = db.rooms.find(r => r.listingId === listing.id && r.memberIds.includes(user.id) && r.memberIds.includes(contactId));
        if (!room) { room = { id: id(), listingId: listing.id, memberIds: [user.id, contactId], createdAt: now() }; db.rooms.push(room); await save(); emit(contactId, 'room', { roomId: room.id }); }
        return json(res, 200, roomView(room, user.id));
      }
      if (pathname === '/api/rooms/direct' && method === 'POST') {
        if (user.role !== 'broker') return error(res, 403, 'Broker access only');
        const b = await body(req); const buyer = db.users.find(u => u.id === b.buyerId && u.role === 'buyer' && u.discoverable === true);
        if (!buyer) return error(res, 404, 'Buyer not available for broker contact');
        let room = db.rooms.find(r => !r.listingId && r.memberIds.includes(user.id) && r.memberIds.includes(buyer.id));
        if (!room) { room = { id: id(), memberIds: [user.id, buyer.id], topic: 'Broker introduction', createdAt: now() }; db.rooms.push(room); await save(); emit(buyer.id, 'room', { roomId: room.id }); }
        return json(res, 200, roomView(room, user.id));
      }
      const messagesMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/messages$/);
      if (messagesMatch) {
        const room = roomFor(messagesMatch[1], user.id); if (!room) return error(res, 403, 'Room access denied');
        if (method === 'GET') return json(res, 200, db.messages.filter(m => m.roomId === room.id));
        if (method === 'POST') {
          const b = await body(req); if (!requireText(b.text, 2000)) return error(res, 400, 'Message must be 1–2000 characters');
          const message = { id: id(), roomId: room.id, senderId: user.id, text: b.text.trim(), createdAt: now() };
          db.messages.push(message); await save();
          for (const member of room.memberIds) emit(member, 'message', message);
          return json(res, 201, message);
        }
      }
      const signalMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/signal$/);
      if (signalMatch && method === 'POST') {
        const room = roomFor(signalMatch[1], user.id); if (!room) return error(res, 403, 'Room access denied');
        const b = await body(req);
        if (!['invite', 'accept', 'reject', 'offer', 'answer', 'ice', 'end'].includes(b.type) || !requireText(b.callId, 100)) return error(res, 400, 'Invalid call signal');
        if (b.type === 'invite' && !['audio', 'video'].includes(b.mode)) return error(res, 400, 'Invalid call mode');
        const signal = { roomId: room.id, from: user.id, type: b.type, callId: b.callId, mode: b.mode, payload: b.payload || null };
        for (const member of room.memberIds) if (member !== user.id) emit(member, 'signal', signal);
        return json(res, 200, { ok: true });
      }
      return error(res, 404, 'Not found');
    }
    if (method !== 'GET' && method !== 'HEAD') return error(res, 405, 'Method not allowed');
    const file = pathname === '/' ? path.join(publicDir, 'index.html') : path.resolve(publicDir, '.' + decodeURIComponent(pathname));
    if (!file.startsWith(publicDir + path.sep) && file !== path.join(publicDir, 'index.html')) return error(res, 403, 'Forbidden');
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return error(res, 404, 'Not found');
    res.writeHead(200, { 'content-type': (staticTypes[path.extname(file)] || 'application/octet-stream') + '; charset=utf-8' });
    return fs.createReadStream(file).pipe(res);
  } catch (e) { return error(res, e.message === 'Request too large' ? 413 : 400, e.message || 'Request failed'); }
});

function login(res, user, req) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { userId: user.id, expires: Date.now() + 7 * 86400000 });
  const secure = req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  res.setHeader('set-cookie', `lc_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${secure}`);
  return json(res, 200, meView(user));
}
function validateListing(b) {
  if (!requireText(b.title, 100) || !requireText(b.description, 2000) || !requireText(b.location, 120)) return 'Enter title, description, and location';
  if (!(Number(b.price) > 0) || !(Number(b.area) > 0)) return 'Price and area must be positive';
  if (!Number.isFinite(Number(b.lat)) || Number(b.lat) < -90 || Number(b.lat) > 90 || !Number.isFinite(Number(b.lng)) || Number(b.lng) < -180 || Number(b.lng) > 180) return 'Enter valid coordinates';
  if (b.image && (typeof b.image !== 'string' || !/^data:image\/(jpeg|png|webp);base64,/.test(b.image) || b.image.length > 1_500_000)) return 'Upload a JPEG, PNG, or WebP image under 1 MB';
  return null;
}

if (process.env.NODE_ENV !== 'test') server.listen(port, () => console.log(`LandConnect: http://localhost:${port}`));
