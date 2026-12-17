const app = document.querySelector('#app');
const callLayer = document.createElement('div');
document.body.append(callLayer);
const state = { me: null, view: 'home', authMode: 'login', role: 'buyer', listings: [], rooms: [], room: null, messages: [], listing: null, edit: null, search: '', buyers: [], representation: [], call: null, eventSource: null };
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => `₹${Number(n).toLocaleString('en-IN')}`;
const api = async (path, options = {}) => {
  const res = await fetch('/api' + path, { credentials: 'same-origin', headers: { 'content-type': 'application/json' }, ...options });
  const value = await res.json();
  if (!res.ok) throw new Error(value.error || 'Request failed');
  return value;
};
const post = (path, data) => api(path, { method: 'POST', body: JSON.stringify(data) });
const toast = message => { document.querySelector('.toast')?.remove(); const el = document.createElement('div'); el.className = 'toast'; el.textContent = message; document.body.append(el); setTimeout(() => el.remove(), 3500); };
const initials = name => esc(String(name || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase());
const time = value => new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const mapUrl = (lat, lng) => {
  const a = Number(lat), b = Number(lng), d = .012;
  return `https://www.openstreetmap.org/export/embed.html?bbox=${b-d}%2C${a-d}%2C${b+d}%2C${a+d}&layer=mapnik&marker=${a}%2C${b}`;
};
const icon = { home: '⌂', chats: '◉', list: '▣', network: '◎', profile: '●' };

function render() {
  if (!state.me) { app.innerHTML = authHtml(); bindAuth(); return; }
  const isChat = state.view === 'chat';
  app.innerHTML = `<div class="shell">${headerHtml()}${isChat ? chatHtml() : `<main class="content">${pageHtml()}</main>`}${!isChat ? navHtml() : '<nav class="tabs"><button class="tab" id="backChats"><span>‹</span>Chats</button></nav>'}</div>`;
  bindCommon();
  if (state.view === 'home') bindHome();
  if (state.view === 'detail') bindDetail();
  if (state.view === 'list') bindListings();
  if (state.view === 'network') bindNetwork();
  if (state.view === 'form') bindForm();
  if (state.view === 'chats') bindChats();
  if (isChat) bindChat();
  if (state.view === 'profile') bindProfile();
}
function authHtml() {
  const register = state.authMode === 'register';
  return `<div class="auth-wrap"><div class="auth-top"><div class="brand">Land<em>Connect</em></div><h1>Find land.<br>Make your move.</h1><p>Discover opportunities, connect privately, and meet face to face from anywhere.</p></div><div class="auth-card"><h2>${register ? 'Create your account' : 'Welcome back'}</h2><form id="authForm" class="form">${register ? `<div class="field"><label>Full name</label><input name="name" maxlength="80" required autocomplete="name"></div>` : ''}<div class="field"><label>Email address</label><input name="email" type="email" required autocomplete="email"></div><div class="field"><label>Password</label><input name="password" type="password" required minlength="8" autocomplete="${register ? 'new-password' : 'current-password'}"></div>${register ? `<div class="field"><label>I am a</label><div class="role-grid">${['buyer', 'seller', 'broker'].map(r => `<button type="button" class="role ${state.role === r ? 'selected' : ''}" data-role="${r}">${r[0].toUpperCase() + r.slice(1)}</button>`).join('')}</div></div>` : ''}<button class="btn wide" type="submit">${register ? 'Create account' : 'Sign in'} →</button></form><div class="auth-switch">${register ? 'Already have an account?' : 'New to LandConnect?'} <button id="switchAuth">${register ? 'Sign in' : 'Create account'}</button></div></div></div>`;
}
function bindAuth() {
  document.querySelector('#switchAuth').onclick = () => { state.authMode = state.authMode === 'login' ? 'register' : 'login'; render(); };
  document.querySelectorAll('[data-role]').forEach(b => b.onclick = () => { state.role = b.dataset.role; document.querySelectorAll('[data-role]').forEach(x => x.classList.toggle('selected', x === b)); });
  document.querySelector('#authForm').onsubmit = async e => {
    e.preventDefault(); const f = new FormData(e.target);
    try { state.me = await post(state.authMode === 'login' ? '/login' : '/register', Object.fromEntries([...f, ['role', state.role]])); await refresh(); connectEvents(); render(); }
    catch (err) { toast(err.message); }
  };
}
function headerHtml() {
  if (state.view === 'chat' && state.room) return `<header class="top"><div class="chat-head"><button class="back" id="back">‹</button><div class="avatar">${initials(state.room.peer.name)}</div><div class="name">${esc(state.room.peer.name)}<small>${esc(state.room.listing?.title || state.room.topic)}</small></div><button class="icon-btn" id="audioCall" title="Audio call">☎</button><button class="icon-btn" id="videoCall" title="Video call">▣</button></div></header>`;
  if (['detail', 'form'].includes(state.view)) return `<header class="top"><div class="toprow"><button class="back" id="back">‹</button><div class="brand">Land<em>Connect</em></div><span style="width:30px"></span></div></header>`;
  const subtitles = { home: 'Land that feels like possibility', list: 'Manage your properties', network: 'Connect buyers and sellers', chats: 'Your private conversations', profile: 'Your account' };
  return `<header class="top"><div class="toprow"><div><div class="eyebrow">THE LAND MARKETPLACE</div><div class="brand">Land<em>Connect</em></div></div><div class="avatar">${initials(state.me.name)}</div></div><p class="subtitle">${subtitles[state.view] || ''}</p></header>`;
}
function navHtml() {
  const items = [['home','Explore'],['chats','Chats'],['list',state.me.role === 'buyer' ? 'Saved' : 'My land'],...(state.me.role === 'broker' ? [['network','Network']] : []),['profile','Profile']];
  return `<nav class="tabs">${items.map(([v,label]) => `<button class="tab ${state.view === v ? 'active' : ''}" data-view="${v}"><span>${icon[v]}</span>${label}</button>`).join('')}</nav>`;
}
function pageHtml() {
  switch (state.view) {
    case 'home': return `<div class="hero"><div><div class="eyebrow">EXPLORE WITH CONFIDENCE</div><h1>Find your next<br>piece of earth.</h1><p>Browse land and talk directly to owners.</p></div></div><div class="search"><span>⌕</span><input id="search" placeholder="Search by land or location" value="${esc(state.search)}"></div><div class="section-title"><h2>Available land</h2><span class="muted">${state.listings.length} listings</span></div><div id="listingResults">${listingCards()}</div>`;
    case 'detail': return detailHtml();
    case 'list': return listHtml();
    case 'network': return networkHtml();
    case 'form': return formHtml();
    case 'chats': return chatsHtml();
    case 'profile': return `<div class="panel"><div class="profile-row"><div class="avatar">${initials(state.me.name)}</div><div><h2>${esc(state.me.name)}</h2><p>${esc(state.me.role[0].toUpperCase() + state.me.role.slice(1))} account</p></div></div></div>${state.me.role === 'buyer' ? `<div class="panel"><h3>Broker discovery</h3><p class="muted">Allow brokers to see your name and start a private conversation. Your email stays hidden.</p><label class="toggle-row"><input id="discoverable" type="checkbox" ${state.me.discoverable ? 'checked' : ''}> Let brokers find me</label></div>` : ''}<div class="panel"><h3>Private by design</h3><p class="muted">Conversations and calls stay inside LandConnect. Your email address and phone number are never shown to other members.</p></div><button class="btn ghost wide" id="logout">Sign out</button>`;
  }
}
function listingCards(list = state.listings.filter(l => `${l.title} ${l.location}`.toLowerCase().includes(state.search.toLowerCase()))) {
  if (!list.length) return `<div class="empty"><div class="emoji">⌁</div><h3>No land found yet</h3><p>Try another search or check back soon.</p></div>`;
  return list.map(l => `<article class="card"><div class="card-media ${l.image ? '' : 'no-image'}">${l.image ? `<img src="${l.image}" alt="${esc(l.title)}">` : ''}<span class="pill">${esc(l.owner.role)}</span></div><div class="card-body"><h3 class="card-title">${esc(l.title)}</h3><div class="muted">⌖ ${esc(l.location)} · ${esc(l.area)} acres</div><div class="card-foot"><div><div class="price">${money(l.price)}</div><div class="muted">Listed by ${esc(l.owner.name)}</div></div><button class="btn secondary" data-detail="${l.id}">View land →</button></div></div></article>`).join('');
}
function detailHtml() {
  const l = state.listing; if (!l) return '';
  const own = l.ownerId === state.me.id;
  return `<div class="detail"><div class="detail-media">${l.image ? `<img src="${l.image}" alt="${esc(l.title)}">` : ''}</div><span class="pill">${esc(l.owner.role)} listing</span><h1>${esc(l.title)}</h1><div class="muted">⌖ ${esc(l.location)}</div><div class="stats"><div class="stat"><small>Asking price</small><strong>${money(l.price)}</strong></div><div class="stat"><small>Land area</small><strong>${esc(l.area)} acres</strong></div></div><h3>About this land</h3><p class="muted" style="line-height:1.6;white-space:pre-wrap">${esc(l.description)}</p><h3>Location</h3><iframe class="map" loading="lazy" title="Land location map" src="${mapUrl(l.lat,l.lng)}"></iframe><p class="hint">Coordinates: ${l.lat}, ${l.lng}. <a target="_blank" rel="noopener" href="https://www.openstreetmap.org/?mlat=${l.lat}&mlon=${l.lng}#map=14/${l.lat}/${l.lng}">Open larger map</a></p><div class="spacer"></div>${own ? `<div class="actions"><button class="btn secondary" id="editListing">Edit</button><button class="btn danger" id="deleteListing">Delete</button></div>` : `<button class="btn wide" id="contactOwner">Message ${esc(l.owner.name)} →</button>`}${l.brokers?.length ? `<div class="section-title"><h2>Seller-approved brokers</h2></div>${l.brokers.map(b => `<div class="contact-row"><span>${esc(b.name)}</span>${b.id !== state.me.id ? `<button class="btn secondary" data-contact-broker="${b.id}">Message</button>` : '<span class="muted">You</span>'}</div>`).join('')}` : ''}</div>`;
}
function listHtml() {
  if (state.me.role === 'buyer') return `<div class="empty"><div class="emoji">◈</div><h3>Explore the marketplace</h3><p>Buyers can browse land and start private conversations with sellers and brokers.</p><button class="btn" data-view="home">Explore land</button></div>`;
  const mine = state.listings.filter(l => l.ownerId === state.me.id);
  const requests = state.me.role === 'seller' ? state.representation.filter(r => ['pending', 'approved'].includes(r.status)) : [];
  return `<button class="btn wide" id="newListing">＋ Add land listing</button>${requests.length ? `<div class="section-title"><h2>Broker requests</h2></div>${requests.map(r => `<div class="panel"><strong>${esc(r.broker.name)}</strong><p class="muted">${esc(r.listing.title)} · ${r.status === 'pending' ? 'Wants to represent your listing' : 'Approved broker'}</p><div class="actions">${r.status === 'pending' ? `<button class="btn" data-representation-approve="${r.id}">Approve</button><button class="btn secondary" data-representation-reject="${r.id}">Decline</button>` : `<button class="btn secondary" data-representation-remove="${r.id}">Remove broker</button>`}</div></div>`).join('')}` : ''}<div class="section-title"><h2>My listings</h2><span class="muted">${mine.length} total</span></div>${listingCards(mine)}`;
}
function networkHtml() {
  if (state.me.role !== 'broker') return '';
  const sellerListings = state.listings.filter(l => l.owner.role === 'seller');
  return `<div class="panel"><h3>Broker network</h3><p class="muted">Find buyers who chose broker discovery. Ask sellers for permission before representing their land. Chat and call privately.</p></div><div class="section-title"><h2>Available buyers</h2><span class="muted">${state.buyers.length}</span></div>${state.buyers.length ? state.buyers.map(b => `<div class="contact-row"><span><strong>${esc(b.name)}</strong><small>Buyer</small></span><button class="btn secondary" data-contact-buyer="${b.id}">Message</button></div>`).join('') : `<div class="empty"><h3>No buyers visible yet</h3><p>Buyers can enable broker discovery in Profile.</p></div>`}<div class="section-title"><h2>Seller listings</h2><span class="muted">${sellerListings.length}</span></div>${sellerListings.length ? sellerListings.map(l => { const r = [...state.representation].reverse().find(x => x.listingId === l.id); return `<div class="panel"><strong>${esc(l.title)}</strong><p class="muted">${esc(l.owner.name)} · ${esc(l.location)} · ${money(l.price)}</p><div class="actions"><button class="btn secondary" data-detail="${l.id}">View</button>${r?.status === 'approved' ? `<button class="btn ghost" data-representation-remove="${r.id}">Stop representing</button>` : r?.status === 'pending' ? `<button class="btn ghost" data-representation-remove="${r.id}">Withdraw request</button>` : `<button class="btn" data-representation-request="${l.id}">Ask to represent</button>`}</div>${r ? `<p class="hint">Status: ${esc(r.status)}</p>` : ''}</div>`; }).join('') : `<div class="empty"><h3>No seller listings yet</h3></div>`}`;
}
function formHtml() {
  const l = state.edit || {};
  return `<h2 style="font:800 22px Manrope,sans-serif">${state.edit ? 'Edit listing' : 'Add land listing'}</h2><form id="listingForm" class="form panel"><div class="field"><label>Title</label><input name="title" required maxlength="100" value="${esc(l.title)}" placeholder="e.g. Green valley plot"></div><div class="field"><label>Description</label><textarea name="description" required maxlength="2000" placeholder="Describe access, terrain, utilities, and nearby landmarks">${esc(l.description)}</textarea></div><div class="field-row"><div class="field"><label>Price (₹)</label><input name="price" type="number" min="1" required value="${esc(l.price)}"></div><div class="field"><label>Area (acres)</label><input name="area" type="number" min="0.01" step="any" required value="${esc(l.area)}"></div></div><div class="field"><label>Location name</label><input name="location" required maxlength="120" value="${esc(l.location)}" placeholder="City, district, state"></div><div class="field-row"><div class="field"><label>Latitude</label><input name="lat" type="number" min="-90" max="90" step="any" required value="${esc(l.lat)}" placeholder="12.9716"></div><div class="field"><label>Longitude</label><input name="lng" type="number" min="-180" max="180" step="any" required value="${esc(l.lng)}" placeholder="77.5946"></div></div><button type="button" class="btn secondary" id="myLocation">⌖ Use my location</button><div class="field"><label>Property image</label><div class="upload"><input name="image" type="file" accept="image/png,image/jpeg,image/webp"><p>JPEG, PNG, or WebP under 1 MB</p></div></div><button class="btn wide" type="submit">${state.edit ? 'Save changes' : 'Publish listing'}</button></form>`;
}
function chatsHtml() {
  if (!state.rooms.length) return `<div class="empty"><div class="emoji">◉</div><h3>No conversations yet</h3><p>Open a land listing to message its owner, or use the broker Network to contact a buyer.</p><button class="btn" data-view="home">Explore land</button></div>`;
  return `<div class="panel" style="padding:0 15px">${state.rooms.map(r => `<button class="chat-list-item" data-room="${r.id}"><span class="avatar">${initials(r.peer.name)}</span><span class="meta"><strong>${esc(r.peer.name)}</strong><small>${esc(r.listing?.title || r.topic)}</small></span><span>›</span></button>`).join('')}</div>`;
}
function chatHtml() {
  return `<div class="chat-body" id="chatBody">${state.messages.length ? state.messages.map(m => `<div class="bubble ${m.senderId === state.me.id ? 'mine' : ''}">${esc(m.text)}<small>${time(m.createdAt)}</small></div>`).join('') : `<div class="empty"><div class="emoji">✦</div><h3>Conversation started</h3><p>Ask about the land or start a private call.</p></div>`}</div><form class="composer" id="messageForm"><input name="text" aria-label="Message" maxlength="2000" autocomplete="off" placeholder="Type a message…" required><button class="btn" aria-label="Send message">➤</button></form>`;
}
function bindCommon() {
  document.querySelectorAll('[data-view]').forEach(el => el.onclick = () => { state.view = el.dataset.view; render(); });
  document.querySelectorAll('[data-detail]').forEach(el => el.onclick = () => { state.listing = state.listings.find(l => l.id === el.dataset.detail); state.view = 'detail'; render(); });
  document.querySelector('#back')?.addEventListener('click', () => { state.view = state.view === 'chat' ? 'chats' : state.view === 'form' ? 'list' : 'home'; render(); });
  document.querySelector('#backChats')?.addEventListener('click', () => { state.view = 'chats'; render(); });
}
function bindHome() {
  document.querySelector('#search').oninput = e => { state.search = e.target.value; document.querySelector('#listingResults').innerHTML = listingCards(); document.querySelectorAll('[data-detail]').forEach(el => el.onclick = () => { state.listing = state.listings.find(l => l.id === el.dataset.detail); state.view = 'detail'; render(); }); };
}
function bindDetail() {
  document.querySelector('#contactOwner')?.addEventListener('click', async () => { try { const room = await post('/rooms', { listingId: state.listing.id }); await refreshRooms(); await openRoom(room.id); } catch(e) { toast(e.message); } });
  document.querySelectorAll('[data-contact-broker]').forEach(el => el.onclick = async () => { try { const room = await post('/rooms', { listingId: state.listing.id, contactId: el.dataset.contactBroker }); await refreshRooms(); await openRoom(room.id); } catch(e) { toast(e.message); } });
  document.querySelector('#editListing')?.addEventListener('click', () => { state.edit = state.listing; state.view = 'form'; render(); });
  document.querySelector('#deleteListing')?.addEventListener('click', async () => { if (!confirm('Delete this listing?')) return; try { await api('/listings/' + state.listing.id, { method: 'DELETE' }); await refreshListings(); state.view = 'list'; render(); toast('Listing deleted'); } catch(e) { toast(e.message); } });
}
function bindListings() {
  document.querySelector('#newListing')?.addEventListener('click', () => { state.edit = null; state.view = 'form'; render(); });
  bindRepresentation();
}
function bindNetwork() {
  bindRepresentation();
  document.querySelectorAll('[data-contact-buyer]').forEach(el => el.onclick = async () => { try { const room = await post('/rooms/direct', { buyerId: el.dataset.contactBuyer }); await refreshRooms(); await openRoom(room.id); } catch(e) { toast(e.message); } });
}
function bindRepresentation() {
  document.querySelectorAll('[data-representation-request]').forEach(el => el.onclick = async () => { try { await post('/representation', { listingId: el.dataset.representationRequest }); await refreshRepresentation(); render(); toast('Request sent to seller'); } catch(e) { toast(e.message); } });
  document.querySelectorAll('[data-representation-approve], [data-representation-reject]').forEach(el => el.onclick = async () => { try { await post('/representation/' + (el.dataset.representationApprove || el.dataset.representationReject), { status: el.dataset.representationApprove ? 'approved' : 'rejected' }); await Promise.all([refreshListings(), refreshRepresentation()]); render(); toast('Broker request updated'); } catch(e) { toast(e.message); } });
  document.querySelectorAll('[data-representation-remove]').forEach(el => el.onclick = async () => { try { await api('/representation/' + el.dataset.representationRemove, { method: 'DELETE' }); await Promise.all([refreshListings(), refreshRepresentation()]); render(); toast('Broker connection removed'); } catch(e) { toast(e.message); } });
}
function bindProfile() {
  document.querySelector('#logout')?.addEventListener('click', logout);
  document.querySelector('#discoverable')?.addEventListener('change', async e => { try { state.me = await post('/me/discovery', { discoverable: e.target.checked }); toast(e.target.checked ? 'Brokers can find you' : 'Broker discovery turned off'); } catch(err) { e.target.checked = !e.target.checked; toast(err.message); } });
}
function bindForm() {
  const form = document.querySelector('#listingForm');
  document.querySelector('#myLocation').onclick = () => navigator.geolocation?.getCurrentPosition(p => { form.elements.namedItem('lat').value = p.coords.latitude.toFixed(6); form.elements.namedItem('lng').value = p.coords.longitude.toFixed(6); toast('Location added'); }, e => toast(e.message));
  form.onsubmit = async e => {
    e.preventDefault(); const f = new FormData(form); let image = state.edit?.image || '';
    const file = f.get('image');
    if (file?.size) { if (file.size > 1_000_000) return toast('Image must be under 1 MB'); image = await new Promise(resolve => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.readAsDataURL(file); }); }
    const data = Object.fromEntries(f); data.image = image; delete data.imageFile;
    try { const l = await api(state.edit ? '/listings/' + state.edit.id : '/listings', { method: state.edit ? 'PUT' : 'POST', body: JSON.stringify(data) }); await refreshListings(); state.listing = l; state.view = 'detail'; render(); toast(state.edit ? 'Listing updated' : 'Listing published'); }
    catch(err) { toast(err.message); }
  };
}
function bindChats() { document.querySelectorAll('[data-room]').forEach(el => el.onclick = () => openRoom(el.dataset.room)); }
function bindChat() {
  const body = document.querySelector('#chatBody'); body.scrollTop = body.scrollHeight;
  document.querySelector('#messageForm').onsubmit = async e => { e.preventDefault(); const input = e.target.querySelector('input[name="text"]'); const value = input.value.trim(); if (!value) return; input.value = ''; try { await post(`/rooms/${state.room.id}/messages`, { text: value }); } catch(err) { toast(err.message); input.value = value; } };
  document.querySelector('#audioCall').onclick = () => startCall('audio');
  document.querySelector('#videoCall').onclick = () => startCall('video');
}
async function refreshListings() { state.listings = await api('/listings'); }
async function refreshRooms() { state.rooms = await api('/rooms'); }
async function refreshRepresentation() { state.representation = state.me.role === 'buyer' ? [] : await api('/representation'); }
async function refreshBuyers() { state.buyers = state.me.role === 'broker' ? await api('/broker/buyers') : []; }
async function refresh() { await Promise.all([refreshListings(), refreshRooms(), refreshRepresentation(), refreshBuyers()]); }
async function openRoom(roomId) { try { state.room = state.rooms.find(r => r.id === roomId); if (!state.room) { await refreshRooms(); state.room = state.rooms.find(r => r.id === roomId); } state.messages = await api(`/rooms/${roomId}/messages`); state.view = 'chat'; render(); } catch(e) { toast(e.message); } }
function connectEvents() {
  state.eventSource?.close(); const es = new EventSource('/api/events'); state.eventSource = es;
  es.addEventListener('room', async () => { await refreshRooms(); if (state.view === 'chats') render(); else toast('New conversation'); });
  es.addEventListener('representation', async () => { await Promise.all([refreshListings(), refreshRepresentation()]); if (['list', 'network', 'detail'].includes(state.view)) { if (state.listing) state.listing = state.listings.find(l => l.id === state.listing.id); render(); } else toast('Broker request updated'); });
  es.addEventListener('discovery', async () => { await refreshBuyers(); if (state.view === 'network') render(); });
  es.addEventListener('message', e => { const m = JSON.parse(e.data); if (state.room?.id === m.roomId) { state.messages.push(m); if (state.view === 'chat') render(); } else toast('New message'); });
  es.addEventListener('signal', e => handleSignal(JSON.parse(e.data)).catch(err => { toast(err.message); endCall(false); }));
}
async function logout() { await post('/logout', {}); state.eventSource?.close(); state.me = null; state.view = 'home'; render(); }

async function signal(type, payload) { return post(`/rooms/${state.call.roomId}/signal`, { type, callId: state.call.id, mode: state.call.mode, payload }); }
function callHtml() {
  const c = state.call; if (!c) return '';
  const other = c.peer?.name || 'LandConnect member';
  const video = c.mode === 'video' && !['incoming','ringing'].includes(c.status);
  return `<div class="call-screen">${video ? `<div class="video-grid"><video id="remoteVideo" autoplay playsinline></video><div class="fallback" id="remoteFallback">Connecting video…</div><video id="localVideo" autoplay muted playsinline></video></div>` : `<div class="call-avatar">${initials(other)}</div>`}<h2 style="${video ? 'position:absolute;bottom:145px' : ''}">${esc(other)}</h2><p style="${video ? 'position:absolute;bottom:118px' : ''}">${c.status === 'incoming' ? `Incoming ${c.mode} call` : c.status === 'ringing' ? 'Ringing…' : c.status === 'failed' ? 'Connection failed. Try another network.' : c.status === 'connecting' ? 'Connecting…' : `${c.mode === 'video' ? 'Video' : 'Audio'} call`}</p>${c.mode === 'audio' ? '<audio id="remoteAudio" autoplay playsinline></audio>' : ''}${c.audioBlocked ? `<button class="btn sound-prompt" id="enableSound" ${video ? 'style="bottom:205px"' : ''}>Tap to hear sound</button>` : ''}<div class="call-actions">${c.status === 'incoming' ? `<button id="reject" class="hang" title="Decline">✕</button><button id="accept" style="background:#2eac76" title="Accept">☎</button>` : `<button id="mute" title="Mute microphone">♩</button>${c.mode === 'video' ? `<button id="camera" title="Toggle camera">▣</button>` : ''}<button id="hang" class="hang" title="End call">✕</button>`}</div></div>`;
}
function renderCall() {
  callLayer.innerHTML = callHtml();
  const c = state.call; if (!c) return;
  document.querySelector('#reject')?.addEventListener('click', async () => { await signal('reject'); endCall(false); });
  document.querySelector('#accept')?.addEventListener('click', async () => { try { c.status = 'connecting'; renderCall(); await prepareMedia(); await signal('accept'); } catch(e) { toast(e.message); await signal('reject'); endCall(false); } });
  document.querySelector('#hang')?.addEventListener('click', () => endCall(true));
  document.querySelector('#mute')?.addEventListener('click', e => { const track = c.stream?.getAudioTracks()[0]; if (track) { track.enabled = !track.enabled; e.target.style.background = track.enabled ? '' : '#b67842'; } });
  document.querySelector('#camera')?.addEventListener('click', e => { const track = c.stream?.getVideoTracks()[0]; if (track) { track.enabled = !track.enabled; e.target.style.background = track.enabled ? '' : '#b67842'; } });
  document.querySelector('#enableSound')?.addEventListener('click', async () => { const media = document.querySelector('#remoteVideo, #remoteAudio'); try { await media.play(); c.audioBlocked = false; document.querySelector('#enableSound')?.remove(); } catch { toast('Browser blocked sound. Check site sound settings.'); } });
  if (c.stream && document.querySelector('#localVideo')) document.querySelector('#localVideo').srcObject = c.stream;
  if (c.remoteStream?.getTracks().length) {
    const media = document.querySelector('#remoteVideo, #remoteAudio');
    if (media) {
      media.srcObject = c.remoteStream;
      media.muted = false;
      media.volume = 1;
      const playback = media.play();
      playback?.catch(error => { if (state.call === c && error.name === 'NotAllowedError' && !c.audioBlocked) { c.audioBlocked = true; renderCall(); } });
      document.querySelector('#remoteFallback')?.remove();
    }
  }
}
async function startCall(mode) {
  if (state.call) return toast('Finish the current call first');
  if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) return toast('Calls need a secure browser context (HTTPS or localhost)');
  state.call = { id: crypto.randomUUID(), roomId: state.room.id, peer: state.room.peer, mode, status: 'ringing', pendingIce: [] };
  renderCall();
  try { await signal('invite'); } catch(e) { toast(e.message); endCall(false); }
}
async function prepareMedia() {
  const c = state.call;
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera and microphone require HTTPS or localhost');
  c.stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: c.mode === 'video' });
  c.remoteStream = new MediaStream();
  c.pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
  c.stream.getTracks().forEach(track => c.pc.addTrack(track, c.stream));
  c.pc.onicecandidate = e => { if (e.candidate && state.call?.id === c.id) signal('ice', e.candidate.toJSON()).catch(console.error); };
  c.pc.ontrack = e => { if (!c.remoteStream.getTracks().some(t => t.id === e.track.id)) c.remoteStream.addTrack(e.track); renderCall(); };
  c.pc.onconnectionstatechange = () => {
    if (state.call !== c) return;
    if (c.pc.connectionState === 'connected') { c.status = 'connected'; renderCall(); }
    if (c.pc.connectionState === 'failed') { c.status = 'failed'; renderCall(); toast('Call could not connect. Try another network.'); }
    if (c.pc.connectionState === 'disconnected') { c.status = 'connecting'; renderCall(); toast('Connection interrupted'); }
  };
  renderCall();
}
async function flushIce() { const c = state.call; while (c?.pendingIce.length && c.pc?.remoteDescription) await c.pc.addIceCandidate(c.pendingIce.shift()); }
async function handleSignal(s) {
  if (s.type === 'invite') {
    if (state.call) { await post(`/rooms/${s.roomId}/signal`, { type: 'reject', callId: s.callId }); return; }
    await refreshRooms(); const room = state.rooms.find(r => r.id === s.roomId); if (!room) return;
    state.call = { id: s.callId, roomId: s.roomId, peer: room.peer, mode: s.mode, status: 'incoming', pendingIce: [] }; renderCall(); return;
  }
  const c = state.call; if (!c || c.id !== s.callId || c.roomId !== s.roomId) return;
  if (s.type === 'reject') { toast('Call declined'); endCall(false); }
  if (s.type === 'end') endCall(false);
  if (s.type === 'accept') { c.status = 'connecting'; renderCall(); await prepareMedia(); const offer = await c.pc.createOffer(); await c.pc.setLocalDescription(offer); await signal('offer', c.pc.localDescription.toJSON()); }
  if (s.type === 'offer') { if (!c.pc) await prepareMedia(); await c.pc.setRemoteDescription(s.payload); await flushIce(); const answer = await c.pc.createAnswer(); await c.pc.setLocalDescription(answer); await signal('answer', c.pc.localDescription.toJSON()); }
  if (s.type === 'answer') { await c.pc.setRemoteDescription(s.payload); await flushIce(); }
  if (s.type === 'ice') { if (c.pc?.remoteDescription) await c.pc.addIceCandidate(s.payload); else c.pendingIce.push(s.payload); }
}
async function endCall(notify) { const c = state.call; if (!c) return; if (notify) signal('end').catch(console.error); c.pc?.close(); c.stream?.getTracks().forEach(t => t.stop()); state.call = null; renderCall(); }

(async () => { try { state.me = await api('/me'); await refresh(); connectEvents(); } catch { state.me = null; } render(); })();
