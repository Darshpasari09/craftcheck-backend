# CraftCheck

Event check-in and attendance tracking app built for the MIC Development Department Stage 2 task (2nd & 3rd Year).

It consists of a Flutter mobile app and a Node.js + SQLite backend deployed on Render (`https://craftcheck-backend.onrender.com`). Organizers can create events, scan attendees in with a camera, export attendance logs as CSV, and query live event stats in plain English. Attendees can browse events, claim a pass, and present a rotating QR code at the gate.

---

## Screenshots

| Attendee Login | Attendee Sign Up | Organizer Login |
| :---: | :---: | :---: |
| ![Attendee Login](screenshots/login_attendee.jpg) | ![Attendee Sign Up](screenshots/signup_attendee.jpg) | ![Organizer Login](screenshots/login_organizer.jpg) |

| Event Portal | Claim Ticket | My Passes |
| :---: | :---: | :---: |
| ![Event Portal](screenshots/event_portal.jpg) | ![Register Modal](screenshots/register_modal.jpg) | ![My Passes](screenshots/my_passes.jpg) |

| Live 15s Rotating QR | Organizer Dashboard | Create Event |
| :---: | :---: | :---: |
| ![Dynamic QR](screenshots/dynamic_qr.jpg) | ![Organizer Dashboard](screenshots/organizer_dashboard.jpg) | ![Create Event](screenshots/create_event.jpg) |

---

## Tech Stack

- **Mobile App:** Flutter (Dart), `provider`, `mobile_scanner`, `qr_flutter`, `http`, `shared_preferences`, `crypto`
- **Backend:** Node.js, Express.js
- **Database:** SQLite3 with Write-Ahead Logging (`WAL` mode)
- **Hosting:** Render (backend)

---

## Core Features

- **Role-based Auth:** Separate Attendee (signup/login) and restricted Organizer access (`pasari@gmail.com`, `darsh@gmail.com`). Role checks are enforced server-side on protected endpoints via request headers (`x-user-role`), not just hidden in the UI.
- **Event Management:** Organizers can create events with capacity limits, date/time, venue, contact info, prerequisites, description, and an optional poster URL, or delete events.
- **Attendee Portal & Passes:** Live seat counter (`44 / 50 SEATS LEFT`), event registration modal, and a `MY PASSES` tab isolated per logged-in user.
- **Live Camera Scanner & Metrics:** Real-time registered count, checked-in count, no-show percentage, verified check-in log with station ID and timestamps, and CSV export.

---

## Design Decisions & Required Tradeoffs

### 1. Preventing Duplicate Check-Ins & Capacity Overbooking
In-memory locks only work on a single process. To make sure two server processes hitting the same database cannot double-check-in an attendee or exceed event capacity, the constraints live in SQLite:
- SQLite runs in **WAL mode** (`PRAGMA journal_mode = WAL;`) so concurrent reads don't block on writes.
- `registrations` enforces `UNIQUE(event_id, user_email)` and checks `COUNT(*)` against `event.capacity` inside an atomic transaction before inserting.
- `checkins` enforces `UNIQUE(event_id, registration_id)`. A second scan of the same registration hits the constraint and returns HTTP `409` with the original check-in time and station (e.g. `Already checked in at 10:56:53 PM via Station-1`).

**Concurrency Proof:**  
`backend/scripts/concurrency_proof.js` fires 100 concurrent `POST /api/checkin` requests using `Promise.all()`. Exactly **1** succeeds and **99** are rejected as duplicates.

### 2. Preventing QR Sharing / Screenshot Abuse
**Approach chosen:** Rotating 15-second HMAC-SHA256 tokens.  
The QR payload is tied to `registration_id` and a 15-second time window (`Math.floor(timestamp / 15000)`). The server accepts the current window and the immediate previous window (`N` and `N - 1`) to tolerate small clock skew or network latency. Any screenshot older than ~15–30 seconds fails validation.

**Tradeoff:** Rotating tokens are much harder to share via screenshots than static or one-time tokens, since a forwarded screenshot expires within seconds. The downside is that the attendee's phone needs an active connection (or an accurate synced clock) to refresh the QR at the gate.

### 3. Offline-First Scanning & Conflict Resolution
If a check-in request times out or fails due to dropped venue Wi-Fi, the scanner appends the scan to `_offlineScanQueue` instead of failing. A background 5-second sync timer automatically flushes queued scans once connectivity returns.

**Edge case (Station A offline, Station B online):**  
If an attendee is scanned offline at Station A, and then scanned online at Station B before Station A reconnects:
1. Station B reaches the server first and writes the authoritative check-in row.
2. When Station A regains connectivity and syncs its queue, the `UNIQUE(event_id, registration_id)` constraint rejects the duplicate insert.
3. Station A clears the item from its queue and logs it as already checked in (`DUPLICATE_SYNCED`) rather than creating a second entry or silently dropping the state.

### 4. AI Event Insights
The Organizer Dashboard includes a natural-language query box (`AI EVENT INSIGHTS`) backed by `backend/ai_service.js`.
- **No hallucinated numbers:** The server queries SQLite first for exact counts (`registered`, `checked_in`, `capacity`, `no_show_rate`, peak check-in hour) and passes those computed numbers as strict context.
- **Deterministic intent engine & fallback:** Rather than letting an external LLM guess stats, `ai_service.js` classifies the question intent and formats the verified DB numbers directly. If the insights handler fails or times out, it falls back to returning the raw event stats instead of a `500` error.

### 5. Live Dashboard: Polling vs. WebSockets
The dashboard currently polls live stats on a short interval via `AppProvider` instead of using WebSockets. WebSockets (`Socket.io`) would be the better long-term solution for instant push updates and lower overhead, but polling was chosen as a time/reliability tradeoff because mobile devices on spotty venue Wi-Fi frequently drop persistent socket connections, whereas stateless HTTP requests pair cleanly with the offline retry queue.

---

## Running Locally

### Backend
```bash
cd backend
npm install
node server.js
```
Runs on port `3000` by default (or `process.env.PORT`).  
To run the concurrency check against a running server:
```bash
node scripts/concurrency_proof.js
```

### Flutter App
```bash
flutter pub get
flutter run
```
By default, the app points to `https://craftcheck-backend.onrender.com/api`. You can switch to a local IP/port anytime using the gear icon on the login screen.
