# WifiPlz

Share and find public Wi-Fi passwords at cafes, libraries, parks and more. Inspired by bugmenot.com, with a game-style UI, votes, levels and achievements.

**Stack:** React (Vite) · Node.js + Express · PostgreSQL

## Features

- Guest mode on first visit: a random player name is generated and saved on the device.
- Google sign-in: keeps your posts, votes and achievements, and lets you change your name. Guest history is moved to the Google account when you sign in.
- Browse popular hotspots, search by location, copy passwords, show a QR code (`WIFI:T:WPA;S:…;P:…;;`).
- Share a password: location (with "Did you mean …?" suggestions), address, SSID, password.
- Thumbs up / down, one vote per device per password.
- "Best rated" sorting uses a time-decayed Wilson score (see below). "Latest" sorts by date.
- Profiles with level, EXP bar and achievements (First Share, Good Neighbor, First Verdict, Popular Post, Five-Star Password, Trusted Source, …).

## Ranking algorithm

- Each vote is weighted by age: `weight = 0.5 ^ (age_in_days / 14)`. Votes lose half their weight every 14 days.
- Score = lower bound of the Wilson 95% confidence interval of the thumbs-up ratio, using the weighted counts.
- Effect: 1 thumbs up and 0 thumbs down scores about 0.21, so one vote cannot win. A password with 40 up / 60 down scores about 0.31. Old votes fade, so a changed password can overtake an old one once it gets its own votes.
- Ties are broken by raw thumbs up, then total voters, then newest first.

## EXP and levels

- Post: +10 EXP · Vote: +2 EXP · Trusted post (3+ thumbs up and more up than down): +30 EXP · Achievement: its own EXP bonus.
- Level = `floor(sqrt(EXP / 50)) + 1`.

## Setup

Requirements: Node.js 18+ and PostgreSQL 13+.

### 1. Database

```powershell
createdb wifiplz
```

Or create the database in pgAdmin. The tables are created automatically on server start from `server/src/schema.sql`.

### 2. API server

```powershell
cd server
copy .env.example .env
# edit .env: DATABASE_URL, APP_SECRET, JWT_SECRET, GOOGLE_CLIENT_ID (optional)
npm install
npm run dev
```

The API runs on http://localhost:4000.

### 3. Web app

```powershell
cd client
copy .env.example .env
# optional: set VITE_GOOGLE_CLIENT_ID (same value as GOOGLE_CLIENT_ID)
npm install
npm run dev
```

Open http://localhost:5173. The Vite dev server proxies `/api` to the API.

### Google sign-in

1. In Google Cloud Console, create an OAuth client ID of type **Web application**.
2. Add `http://localhost:5173` under *Authorized JavaScript origins* (add your production domain too).
3. Put the Client ID in `server/.env` (`GOOGLE_CLIENT_ID`) and `client/.env` (`VITE_GOOGLE_CLIENT_ID`).

Without these values the app still works in guest mode; the Google button shows as not configured.

### Production build

```powershell
cd client
npm run build        # outputs client/dist
```

Serve `client/dist` with any static host, or with the API behind the same domain (then set `VITE_API_URL` to the full API URL when building).

## Security notes

- Wi-Fi passwords must be readable to show and copy them, so they are stored encrypted with AES-256-GCM (key derived from `APP_SECRET`), not hashed.
- Votes are limited per device through a device id stored in both `localStorage` and a cookie. Clearing only one of them does not reset it. Clearing both, or using another browser, does give a new device. An IP-based limit was not added, because many people in one café share an IP.
- Login tokens are JWTs signed with `JWT_SECRET`.
