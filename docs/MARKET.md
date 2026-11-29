# Travel Planner against the market

November 2026. What group travellers use today, what this app lacks, and whether each gap is worth building. Sources are linked; vendor comparison articles are treated as hints, not facts.

## Who we are up against

| App | What it is best at | What it lacks for a group in Japan |
|---|---|---|
| [Wanderlog](https://apps.apple.com/us/app/wanderlog/id1476732439) | Shared itinerary and map; friends join by email or a shared link and edit live; split expenses; Pro links Gmail and exports to Google Maps ([mobile page](https://wanderlog.com/trip-planner-mobile-app)) | No rule-checking planner (closed days, opening hours, ticket times), no Japan pass advice, and sources disagree on whether it has voting ([NomadCrew comparison](https://nomadcrew-landing.pages.dev/blog/best-group-trip-planning-apps-2026/)) |
| [TripIt](https://www.tripit.com/web/blog/travel-tips/best-group-travel-planning-app) | Turns forwarded confirmation emails into one itinerary; Pro adds flight alerts | Built around one traveller's bookings, not a shared plan of places |
| Splitwise | Splitting money | Plans nothing; groups pair it with a planner |
| [NAVITIME Japan Travel](https://apps.apple.com/us/app/id686373726) | Japan route search with Japan Rail Pass and Tokyo Subway Ticket modes, saved routes offline | A route tool, not a group planner |
| Polling tools (for example WhenAvailable) | Agreeing on dates and destinations by vote | Stop at the decision; the plan lives elsewhere |

Where this app already leads: Smart Auto-Plan that never breaks a closed day, an opening hour, a ticket time or a flight; Japan subway pass advice; email import that shows where each detail came from; offline; costs in yen with exchange rates.

## Missing features and decisions

| Feature | Who has it | Decision | Why |
|---|---|---|---|
| Join a trip from a share link | Wanderlog | **Build** (done) | The brief's main ask; without it the app is single-player |
| A profile per person (name, colour) | Wanderlog (accounts) | **Build** (done, no account) | Credit for every change matters in a group; a password is friction a link-joined friend should not need |
| Live co-editing without losing changes | Wanderlog | **Build** (done, changes sync every 3 s) | Two friends adding places at once must both keep them; checked by property tests |
| Who changed what (activity list) | Wanderlog (partial) | **Build** (done) | Builds trust in a shared plan; cheap once changes are logged |
| Vote on places | Rare: polling tools, some planners | **Build** (done) | The real group decision is "which places"; few planners do this, so it sets the app apart and the change log makes it cheap |
| Comments on a place | Wanderlog (notes) | **Build** (done) | Keeps "is this worth it?" next to the place instead of in a separate chat |
| Group expenses tied to members | Wanderlog, Splitwise | **Build** (this run) | The Money tab exists but each phone kept its own costs; in a group they must be shared and credited |
| Shared packing and to-do list | Wanderlog (checklists) | **Build** (this run, behind a flag) | Cheap with the change log, used on every group trip (JR passes, eSIMs, yen cash) |
| Date availability poll | Polling tools | **Build** (this run, behind `datePoll`) | Friends tap free dates in the group sheet and apply the best overlapping window in one click |
| Works across networks (friends in different homes) | Wanderlog (hosted for you) | **Build the path, not the host**: hosting guide in the README, Fly.io and Railway config, a tunnel for quick tests | The biggest gap against Wanderlog: a group plans over days from different homes. Running a public service costs money and needs an owner, so the app ships ready to host and says exactly what hosting takes (HTTPS, a disk, `HOST`/`PORT`) |
| One person on two devices | Wanderlog (accounts) | **Build** (a private link for your other device) | Without it a phone and a laptop join as two people and votes count twice; a link is enough without accounts |
| Flight status alerts | TripIt Pro | **No** | Needs a paid flight-data API and push notifications; out of reach without a backend budget |
| Real transit timetables and IC fares | NAVITIME | **No** | Needs licensed timetable data; the app keeps estimates and hands off to Google Maps, and says so |
| Ticket and document storage | TripIt, Wanderlog Pro | **Not now** | Needs file storage on the server and care with personal documents; phase 2 with accounts |
| Group chat | Some planners | **No** | Every group already has a chat app; per-place comments cover planning talk |
| Export to Google Maps lists | Wanderlog Pro | **Build** (this run, behind `exportRoute`) | Opens any planned day as a multi-stop Google Maps transit route and copies a shareable itinerary |
| AI suggestions for places | Wanderlog (AI assistant) | **Build** (this run, behind `placeSuggest`) | Suggests unvisited places offline from the catalogue, plus optional Claude ideas when an API key is saved |

## Honest limits of the group feature

- Anyone with the link can see and edit the trip. There are no accounts or roles yet.
- It needs the sync server running and reachable from friends' phones: the same Wi-Fi (`npm run friends`), or a hosted `https://` server for friends elsewhere (README, *Host it for friends anywhere*). On a plain `http://` Wi-Fi address, Share falls back to an older copy command and offline reloads do not work.
- Changes arrive within about 3 seconds while the app is open; a phone that was closed catches up when it opens.
