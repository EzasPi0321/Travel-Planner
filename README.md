# Travel Planner

Plan a Japan trip in one place: pick your dates, paste or forward your flight and hotel emails, add places anywhere in Japan, and let **Smart Auto-Plan** sort them into days on a map (Google Maps with your own key, or Leaflet/OpenStreetMap free). Runs on Web, Desktop (Electron), and Mobile (Expo for iOS & Android).

![Auto-Plan sorting a Tokyo wishlist into three coloured days](docs/screenshot.png)

## Run it

You need Node 20 or newer.

### Web
```
npm install
npm run dev
```
Then open http://localhost:5173. `npm test` runs all checks, `npm run build` produces `dist/`.

### Desktop app (Electron)
```
cd desktop && npm install
cd .. && npm run desktop
```
Package an installer with `cd desktop && npm run dist`.

### Mobile app (Expo for iOS & Android)
```
cd mobile && npm install
npx expo start
```
Set `EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_KEY` and `EXPO_PUBLIC_GOOGLE_MAPS_IOS_KEY` in `mobile/.env` for native Google Maps (`eas build` in `mobile/eas.json` builds `.apk` / `.ipa` in the cloud).

### Sync & Email Forwarding Server
```
npm run server
```
Starts the sync API and `POST /api/inbound` email webhook on `http://127.0.0.1:8787`, reachable only from this computer. Set `HOST=0.0.0.0` to sync phones on your Wi-Fi, and `INBOUND_SECRET` to make the email webhook require an `x-inbound-secret` header. Trip codes are long and random because knowing one gives access to that trip. Connect in **Settings → Sync & email forwarding** to share trips across Desktop, iOS and Android and ingest forwarded confirmation emails.

## Plan with friends

One person hosts, everyone else just opens a link.

```
npm install
npm run friends
```

This builds the app and starts the server for your Wi-Fi. It prints an address such as `http://192.168.0.213:8787`.

1. Open that address, tap **Share**, type your name and pick a colour, then **Start and get a link**.
2. Send the link to your friends. They open it on their phones (same Wi-Fi), type a name, pick a colour and tap **Join the trip**.
3. Everyone edits the same trip. Places, moves, Auto-Plan, bookings, votes, comments, costs and the checklist reach everyone within about 3 seconds, and each change shows who made it.

Good to know:

- **Anyone with the link can see and edit the trip.** There are no accounts. Your name and colour are all that is stored about you.
- **The host's computer must stay on** with `npm run friends` running, and friends must be on the same Wi-Fi. For friends anywhere, see **Host it for friends anywhere** below.
- **On a Wi-Fi address (plain `http://`) browsers turn some things off.** Share copies the link with an older copy command; if a browser refuses even that, the app selects the link and asks you to press and hold it to copy. A page reloaded with no signal shows the browser's error page, because offline loading needs `https://`. Hosting with HTTPS fixes both.
- **On your phone and your laptop?** In **Plan with friends**, copy *your link for another device* and open it there. You stay one person, so your votes are not counted twice. Treat that link like a key.
- **Edits made offline are kept** on the phone while the app stays open, and sent when it reconnects. Changes travel one at a time: adding, moving or editing a place only touches that place, and only the fields you changed. So when two people edit at the same moment, both edits are kept. When two people move the *same* place, the move that reaches the server last wins. The rules are checked in `src/collab/changes.test.ts` and `server/shared.test.ts`.
- **Each person can only send changes as themselves.** Joining gives your device a secret for that trip. The server checks it on every change, sets every time itself, and refuses any change that breaks the rules in `src/collab/schema.ts`.
- **Restore points.** The server keeps the trip as it was, at most one copy every ten minutes and the last 30, inside its data file (`snapshots` on each trip). There is no restore button yet.
- **Leaving the group** brings back the trip you had on that device before you joined.

### Share your Claude and Google keys with the group

Keys saved in Settings stay in that one browser. To let everyone in your group trips use yours, copy `.env.example` to `.env`, fill in `ANTHROPIC_API_KEY` and `GOOGLE_MAPS_KEY`, and restart the trip server. It prints which keys it shares.

- **Claude:** the key stays on the server. Members' Claude requests go through it (`/api/shared/<trip>/claude`), only for members of that trip, only for this app's model and answer size, and at most 40 an hour per person and 300 a day per trip.
- **Google Maps:** handed to members for the map and place search. Browser keys are visible to the pages that use them, so restrict it in Google Cloud Console to your app's address.
- Anyone who saves their own key in Settings uses their own instead.

### Host it for friends anywhere

Group trips are mostly planned over days, from different homes, so the server needs a public `https://` address. Any Node host works. What it needs:

- **HTTPS.** Without it, browsers turn off one-tap Share, the share sheet and offline reloads.
- **Node 22** (what the `Dockerfile` uses), running `npm run build` and then `npm start` (the server also serves the app).
- **A data file that survives restarts.** Point `DATA_FILE` at a disk or volume, for example `DATA_FILE=/data/trips.json`.
- **`HOST=0.0.0.0`** and the `PORT` your host gives you. Behind a proxy, set `TRUST_PROXY=1` so rate limits see real addresses.
- **Open the app at its public address before you tap Share.** The link uses the address the app was opened at.

Worked examples:

- **Fly.io.** A `Dockerfile` and `fly.toml` are included. Set a unique `app` name in `fly.toml`, run `fly volumes create trips_data --size 1`, set `INBOUND_SECRET` if you use email forwarding (`fly secrets set INBOUND_SECRET=...`), then `fly deploy`. Fly gives you `https://<app>.fly.dev`.
- **Railway.** Attach a volume at `/data` and set `DATA_FILE=/data/trips.json`, `HOST=0.0.0.0` and `TRUST_PROXY=1`.
- **From your own computer, with a fixed address (recommended).** Make a free account at ngrok.com. On its dashboard, copy *Your Authtoken*, and under *Domains* claim your one free fixed domain (like `quiet-river-trip.ngrok-free.app`). Install ngrok (`winget install --id ngrok.ngrok`), put both in `.env` as `NGROK_AUTHTOKEN` and `NGROK_DOMAIN`, then run `npm run anywhere`. The trip is always at that address, so share links keep working after a restart and every browser remembers who it is. The first time someone opens it, ngrok shows a one-time "You are about to visit" page: tap **Visit Site**. Keep the computer on.
- **From your own computer, no account.** With no `NGROK_DOMAIN` in `.env`, `npm run anywhere` uses a Cloudflare quick tunnel (`winget install --id Cloudflare.cloudflared`). It gets a **new address every time it starts**. A browser keeps its trip, name and group for each address separately, so after a restart everyone needs the new link and joins again as a new person. Fine for a quick test, not for a real trip.
- **Updating the app while it runs.** Leave `npm run anywhere` running and run `npx vite build` in another terminal. The server reads the app's files fresh, so the address stays the same. Restart only after changing `server/`.

`docs/MARKET.md` compares the app with Wanderlog, TripIt, Splitwise and NAVITIME, and says which missing features were built and why.

## What it does

- **Dates.** Pick start and end. Change them later, and places on days that disappear go back to the wishlist instead of being lost.
- **Import bookings.** Paste a confirmation email or drop a `.txt` / `.eml` file. Flights and hotels are read into a form that lights up the text each detail came from. Anything the reader guessed (a date with no year, say) is marked in amber for you to check. Adding a booking stretches the trip to fit it, and importing the same email twice is skipped.
- **AI reading (optional).** Add your own Claude API key in Settings and emails are read by Claude (`claude-opus-5-5`) instead of the built-in reader. The key stays in your browser and is sent only to Anthropic.
- **Add and edit places.** Search about 40 Tokyo places with typical hours and closed days, add your own by name and by tapping the map, or edit any place's hours, closed days, duration and ticket time.
- **Smart Auto-Plan.** Groups places into one area per day, then times each day. It never puts a place on a day it is closed, never schedules a visit outside opening hours, keeps tickets at their time, starts after your landing and ends three hours before your flight. What does not fit is listed with the reason, never dropped.
- **Fastest, Balanced, Cheapest.** A slider that sets when to walk instead of taking the train. It shows the minutes and yen saved against your order before Auto-Plan, and whether a Tokyo Subway 24, 48 or 72-hour ticket pays off.
- **Move things yourself.** Drag stops between days on a computer, or use the move menu on any screen. A hand-made order that breaks a rule is flagged ("Closed this day", "Closes before you finish").
- **Directions & route export.** Every place, hotel and airport has a Directions button, each planned day has a **Route** link to open the full multi-stop route in Google Maps, and you can copy or download the itinerary as `.md`.
- **Place suggestions.** Add Place recommends unvisited stops matching your trip's cities and meals offline, or asks Claude when a key is saved.
- **Date availability poll.** In a group trip, friends tap dates they are free in **Plan with friends** and apply the best overlapping window.
- **Food nearby.** Lunch and dinner stops open restaurant cards with Google ratings next to Tabelog-style scores. These are **sample data** for now.

## What is estimated

Be clear-eyed about these:

- Travel times and fares come from distance (walking 4.8 km/h, train 8 min plus 2.2 min per km, IC-card fare bands), not from timetables. Google Maps has the real routes.
- Opening hours and closed days are typical values and change with holidays.
- Restaurant names and ratings are made up. Live data needs Google Places and a licensed score source (phase 2).
- Forwarding emails to a trip address needs a mail server (phase 2). Phase 1 imports by paste or file.
- There are no accounts. A solo trip lives in this browser; a group trip lives on the trip server and in each member's browser.

## How it is built

React + TypeScript + Vite, MapLibre with OpenFreeMap vector tiles (Leaflet and OpenStreetMap when WebGL is missing, Google Maps when you save a key), Vitest. The planner in `src/plan` is plain functions with no screen, clock or network, so the rules are tested directly (`src/plan/plan.test.ts` checks 600 random plans against every rule). `docs/ARCHITECTURE.md` has the diagrams, the phase 2 database schema and the optimizer design.

| Folder | What |
|---|---|
| `src/plan` | Auto-Plan, the day simulator, trip edits, savings and pass advice |
| `src/import` | The email reader, its test emails, and the optional Claude reader |
| `src/data` | The Tokyo place list and the starter trip |
| `src/ui` | Map, sheets and icons |
| `src/features/food` | Food near a stop. Cut it by deleting the folder and its line in `src/features/index.ts` |
| `mockups/` | The three clickable mockups this app grew from |

Map data © OpenStreetMap contributors.
