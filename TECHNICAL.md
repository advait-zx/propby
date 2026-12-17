# Technical notes

## Stack and rationale

- **Client:** vanilla JavaScript, HTML, CSS. A responsive phone layout keeps the prototype easy to run and demonstrate in two browser sessions. It is a mobile web app rather than a native app.
- **Backend:** Node.js built-in HTTP and crypto modules, REST endpoints, Server-Sent Events (SSE) for live updates and signaling. The PostgreSQL driver is the only install-time dependency.
- **Storage:** JSON file on disk locally, with an atomic temporary-file rename. When `DATABASE_URL` is provided, the same prototype state is stored in one PostgreSQL JSONB row so it survives web-service restarts. Appropriate for a single-process prototype only.
- **Calls:** browser WebRTC peer connections and `getUserMedia`. The backend relays invitations, acceptance/rejection, SDP offers/answers, ICE candidates, and hangups. Media flows peer to peer.
- **Maps:** OpenStreetMap embed for viewing a listing; latitude/longitude inputs or device geolocation for tagging.

The design prioritizes a demonstrable call path and a small backend that can be explained in an interview. It trades scale and native packaging for simplicity within the assignment period.

## Data model

| Collection | Main fields | Relationship |
| --- | --- | --- |
| `users` | id, name, email, role, password salt/hash, buyer discoverable flag | Owns listings; joins rooms |
| `listings` | id, ownerId, title, description, price, area, location, lat, lng, image, createdAt | Owner is a seller or broker |
| `representationRequests` | id, listingId, brokerId, status, createdAt | Seller approves a broker to represent a seller listing |
| `rooms` | id, optional listingId, memberIds, topic, createdAt | Two members: listing contact or broker introduction |
| `messages` | id, roomId, senderId, text, createdAt | Visible only to room members |

Passwords use Node's `scrypt` with per-user random salts. Sessions use random opaque tokens in `HttpOnly`, `SameSite=Strict` cookies and expire after seven days. Sessions are held in server memory and therefore end on restart. API responses expose member names/roles but not email addresses or password data.

## Main API

| Endpoint | Purpose |
| --- | --- |
| `POST /api/register`, `/api/login`, `/api/logout` | Accounts and sessions |
| `GET /api/me` | Current public user profile |
| `POST /api/me/discovery` | Buyer opt-in or opt-out of broker discovery |
| `GET /api/broker/buyers` | Broker view of opted-in buyers, names only |
| `GET/POST /api/representation` | View or request seller listing representation |
| `POST/DELETE /api/representation/:id` | Seller response or seller/broker withdrawal |
| `GET/POST /api/listings` | Browse or publish properties |
| `PUT/DELETE /api/listings/:id` | Edit or delete own property |
| `GET/POST /api/rooms` | List or create a private listing room |
| `POST /api/rooms/direct` | Broker introduction to an opted-in buyer |
| `GET/POST /api/rooms/:id/messages` | Read/send room messages |
| `GET /api/events` | Receive live room, message, and signal events |
| `POST /api/rooms/:id/signal` | Send a WebRTC call signal to the other member |

The server checks authentication and room membership for every room endpoint, including signaling. Only sellers and brokers can publish, and only the owner can edit or delete a listing. A broker can request to represent a seller listing; only that seller can approve it. Once approved, a buyer can choose to contact the broker from the listing. Brokers see only buyers who enabled discovery; the directory provides names and roles, not email addresses. Opting out prevents new broker introductions, while existing conversations remain available. Listing data is public to signed-in users; conversations are private to their two members. The API limits text and image sizes, validates coordinates, and checks same-origin mutations.

## Call flow

```text
Caller                        Server/SSE                      Receiver
  | ---- invite -----------------> | ----------------------------> |
  | <----------------------------- | <--- accept or reject ------- |
  | ---- SDP offer --------------> | ----------------------------> |
  | <----------------------------- | <--- SDP answer ------------- |
  | <------- ICE candidates relayed in both directions --------> |
  | <============= WebRTC audio/video media ===================> |
  | ---- end --------------------> | ----------------------------> |
```

The receiver starts camera/microphone capture after accepting. The caller starts capture after receiving acceptance. Incoming ICE candidates are buffered until the remote description is set. Both sides close tracks and peer connections when the call ends. Rejected calls do not request device access.

The client attaches each incoming track to a remote media stream and explicitly starts playback. If the browser blocks sound playback, the call screen offers a tap-to-hear button. The call shows connected only after the peer connection reports it; a failed connection asks the user to try another network.

## Challenges and solutions

- **Call negotiation timing:** SDP and ICE can arrive at different times. The client queues ICE candidates until the remote description exists.
- **Private real-time communication:** SSE connections are authenticated by the existing session cookie. The server forwards messages and signals only to members of the room.
- **Small image uploads:** Images are stored as data URLs in the JSON file to avoid a separate object store in this prototype; uploads are capped at 1 MB.

## Validation and limitations

`npm test` covers the backend access and signaling path. The candidate reported successful hosted audio and video calls. A demonstration video has not yet been produced. The PostgreSQL path still needs to be deployed and checked after a Render restart.

This is a prototype: it has no TURN relay, push notifications, call history, rate limiting, password reset, moderation, persistent sessions, multi-process signaling, or database migration support. The PostgreSQL storage is a single JSONB record, not a normalized schema; it is intended only for this demo. Render Free Postgres expires after 30 days. A real deployment should use normalized tables, shared session storage, HTTPS, a TURN service, object storage for images, and stronger operational monitoring. The current two-person room is a basic meeting room; group calls are outside this version.

## AI assistance

OpenAI Codex assisted with architecture, implementation, and automated API tests. The candidate should review the code, run the two-device media test, and be prepared to explain the tradeoffs and call flow independently. Do not claim tests or contributions that were not performed.
