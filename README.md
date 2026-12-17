# LandConnect prototype

A phone-sized land marketplace prototype with buyer, seller, and broker accounts; listings; private conversation rooms; and in-app audio/video calling. The client is a responsive mobile web app, not a React Native APK.

## Run locally

Requires Node.js 20 or later.

```bash
npm install
npm start
```

Open `http://localhost:3000` in a browser. To test two users on one computer, use a normal window and an incognito window. To use two physical devices, deploy the server behind HTTPS; browser camera and microphone access requires a secure context. Locally, the server stores prototype data in `data/db.json` (excluded from Git). When `DATABASE_URL` is set, it stores the same data in PostgreSQL.

```bash
npm test
```

The test checks registration, role enforcement, listing creation, broker discovery and seller approval, room access, messaging, and delivery of an incoming call signal over Server-Sent Events.

## Demo walkthrough

1. Register as a **Seller** in one browser session. Open **My land**, add a listing, and enter its location coordinates. A property photo is optional.
2. Register as a **Buyer** in a separate incognito session. Open the listing, inspect the map, and press **Message**. The same private room appears for both accounts.
3. Send a message and verify it appears in both sessions.
4. In the buyer's room, press the phone button for audio or the video button for video. The seller sees an incoming call and can reject or accept it.
5. On acceptance, allow browser camera/microphone access. Verify the two-way stream, mute/camera toggles, and end-call button. Test again with the other call type.
6. Sign in as the **Buyer** and enable **Let brokers find me** in Profile. Sign in as a **Broker** in a third session, open **Network**, and message the buyer. The buyer and broker can chat or call in their private room.
7. In the broker's **Network**, open a seller listing and press **Ask to represent**. The seller approves the request in **My land**. Buyers can then open that listing and choose to message the approved broker. The seller can remove the broker later.

Keep both sessions open during calls. Use headphones if both are on the same computer to avoid feedback. For a video recording, capture the two sessions side by side and show the invitation, acceptance, live streams, and hangup.

## Features and architecture

See [TECHNICAL.md](TECHNICAL.md) for the data model, API, calling flow, privacy controls, decisions, and limitations.

## Deployment requirements

Run the Node server on an HTTPS host that supports long-lived HTTP connections. Do not deploy as a static-only site: the API and signaling endpoint must run continuously. Set `PORT` if the host requires it. On Render Free, create a Free Postgres database and set the web service's `DATABASE_URL` to that database's **internal URL**. The app creates its table automatically. Free Render Postgres expires after 30 days and has no backups. Test audio and video between two distinct networks before sharing a demo link; the included public STUN server may not connect through restrictive NATs without a TURN relay.

## Submission status

Source: https://github.com/advait-zx/propby. Hosted demo: https://propby.onrender.com/. An APK and demonstration video are **not included**. Review the code and documentation before final submission.
