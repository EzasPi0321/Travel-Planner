# Smart Auto-Plan: mockup

**UNREVIEWED.** This is a mockup: no judge has looked at it.

## The idea

You put a Tokyo wishlist into a trip planner, tap one button, and get a sensible day-by-day plan. Nearby places are grouped into one day, closed days and timed tickets are respected, each leg is set to walk or train, and the app tells you whether a transit pass pays off.

## The question

Does Smart Auto-Plan feel like magic: one tap turns a messy Tokyo wishlist into clean day zones, with real time and yen saved?

## Verdict: holds

The before and after makes the case on its own. Thirteen grey lines criss-crossing the city become three colored loops, one per zone. Then "2h 31m saved, ¥5,000 saved" counts up, and the pass advice ("get the 72-hr ticket, so extra walking saves nothing") reads like a friend who knows Tokyo.

## Run it

Open `index.html` in a browser. There is no install and no server (on Windows, double-click it).

## Check these three things

1. Tap **Smart Auto-Plan**. Watch the pins turn into three zones and the train lines draw in day by day.
2. Drag the slider from **Balanced** to **Cheapest**. Walking legs go up (1 → 6 of 16), and the pass box explains why the yen total stays flat.
3. On a lunch or dinner stop, tap **Lunch nearby →** to open the Google and Tabelog cards. Tabelog scores of 3.5 and up are marked top tier.

## What is fake

- **Map:** a hand-drawn SVG using approximate real coordinates. There are no map tiles and no Google Maps.
- **Travel times and fares:** straight-line distance × 1.25 for street detours. Walking is 12.5 min/km. Train is 9 min + 2.4 min/km, with fares from ¥180 to ¥300. There is no Routes API.
- **The "before" plan:** a deliberately bad baseline (wishlist order, train for every leg), so the savings are larger than a careful human planner would see.
- **The optimizer:** k-means (k = 3), then a brute-force check of which day each zone can go on (closed days, a locked ticket), then nearest-neighbour ordering. It is not OR-Tools or VRPTW, and no LLM is involved.
- **The pass:** fixed at ¥1,500 for the Tokyo Subway 72-hr Ticket. In reality it doesn't cover JR lines, and the mockup ignores that.
- **Restaurants:** made-up names with random sample ratings, marked SAMPLE DATA. The photos are gradient placeholders.
- **Lunch timing:** the lunch time near Tsukiji (11:30) overlaps the teamLab slot. Meal windows aren't scheduled properly.
- **Not built:** drag-and-drop, reservations, collaboration, expenses, offline mode, saving.
- **Not produced:** the architecture diagram, schema, algorithm document and full scaffold from the brief. A mockup builds only the moment.

## Replace before building properly

- The names "Google" and "Tabelog" appear only as text labels for rating sources. No logos are used. Tabelog's terms forbid scraping, so the real build needs a licensed data route.
- Place names and opening rules (Ueno museum and Shinjuku Gyoen closed Monday, Tsukiji stalls shut Wednesday) come from general knowledge. Check them against live Places data.
- No third-party art and no fonts are bundled. All type uses system font stacks.

## Paste after `100x` to build it properly

Build the Travel Planner's Smart Auto-Plan for real, as an Expo (web + iOS + Android) app with a FastAPI backend. Keep the mockup's moment: a 3-day Tokyo trip whose unscheduled wishlist turns, with one tap, into colored day zones on a real Google map. The plan must respect opening hours, closed days and locked timed tickets, choose walk or train for each leg using the Routes API with transit fares, and recommend a pass (Tokyo Subway 72-hr vs Suica). Include a Fastest / Balanced / Cheapest slider showing time and yen saved against the user's own order. Use OR-Tools VRPTW for routing and an LLM only to explain the trade-offs. Add "Food near this stop" with Google Places ratings and a licensed Tabelog-style score. Desktop: split pane (list left, map right). Phone: bottom sheet over the map. Start with the optimizer endpoint, the itinerary list and the map. Leave collaboration, expenses and offline mode for later.
