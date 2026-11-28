# Travel Planner

Plan a Tokyo trip in one place: pick your dates, paste your flight and hotel emails, add the places you want to see, and let **Smart Auto-Plan** sort them into days on a map. It keeps closed days, opening hours, ticket times and flights, and shows how many minutes and yen it saved.

![Auto-Plan sorting a Tokyo wishlist into three coloured days](docs/screenshot.png)

## Run it

You need Node 20 or newer.

```
npm install
npm run dev
```

Then open the address it prints (usually http://localhost:5173). Everything saves in your browser.

`npm test` runs the checks (planner rules, the email reader, savings maths). `npm run build` makes a static site in `dist/` that any static host can serve.

## What it does

- **Dates.** Pick start and end. Change them later, and places on days that disappear go back to the wishlist instead of being lost.
- **Import bookings.** Paste a confirmation email or drop a `.txt` / `.eml` file. Flights and hotels are read into a form that lights up the text each detail came from. Anything the reader guessed (a date with no year, say) is marked in amber for you to check. Adding a booking stretches the trip to fit it, and importing the same email twice is skipped.
- **AI reading (optional).** Add your own Claude API key in Settings and emails are read by Claude (`claude-opus-5-5`) instead of the built-in reader. The key stays in your browser and is sent only to Anthropic.
- **Add and edit places.** Search about 40 Tokyo places with typical hours and closed days, add your own by name and by tapping the map, or edit any place's hours, closed days, duration and ticket time.
- **Smart Auto-Plan.** Groups places into one area per day, then times each day. It never puts a place on a day it is closed, never schedules a visit outside opening hours, keeps tickets at their time, starts after your landing and ends three hours before your flight. What does not fit is listed with the reason, never dropped.
- **Fastest, Balanced, Cheapest.** A slider that sets when to walk instead of taking the train. It shows the minutes and yen saved against your order before Auto-Plan, and whether a Tokyo Subway 24, 48 or 72-hour ticket pays off.
- **Move things yourself.** Drag stops between days on a computer, or use the move menu on any screen. A hand-made order that breaks a rule is flagged ("Closed this day", "Closes before you finish").
- **Directions.** Every place, hotel and airport has a Directions button: an estimate from your location (or your hotel area) and an **Open in Google Maps** link that starts from where you are.
- **Food nearby.** Lunch and dinner stops open restaurant cards with Google ratings next to Tabelog-style scores. These are **sample data** for now.

## What is estimated

Be clear-eyed about these:

- Travel times and fares come from distance (walking 4.8 km/h, train 8 min plus 2.2 min per km, IC-card fare bands), not from timetables. Google Maps has the real routes.
- Opening hours and closed days are typical values and change with holidays.
- Restaurant names and ratings are made up. Live data needs Google Places and a licensed score source (phase 2).
- Forwarding emails to a trip address needs a mail server (phase 2). Phase 1 imports by paste or file.
- There are no accounts, no sharing and no sync. Your trip lives in this browser.

## How it is built

React + TypeScript + Vite, Leaflet with OpenStreetMap tiles, Vitest. The planner in `src/plan` is plain functions with no screen, clock or network, so the rules are tested directly (`src/plan/plan.test.ts` checks 600 random plans against every rule). `docs/ARCHITECTURE.md` has the diagrams, the phase 2 database schema and the optimizer design.

| Folder | What |
|---|---|
| `src/plan` | Auto-Plan, the day simulator, trip edits, savings and pass advice |
| `src/import` | The email reader, its test emails, and the optional Claude reader |
| `src/data` | The Tokyo place list and the starter trip |
| `src/ui` | Map, sheets and icons |
| `src/features/food` | Food near a stop. Cut it by deleting the folder and its line in `src/features/index.ts` |
| `mockups/` | The three clickable mockups this app grew from |

Map data © OpenStreetMap contributors.
