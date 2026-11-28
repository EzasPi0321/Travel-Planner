# Travel Planner: combined mockup

This page combines the two earlier mockups, `smart-autoplan/` and `booking-import/`.

## What's on the page

- **Trip dates:** pick start and end dates. The day list and Auto-Plan follow them.
- **Smart Auto-Plan:** the map, three day zones, closed days, the timed teamLab ticket, the Fastest / Balanced / Cheapest slider, time and yen saved, and pass advice.
- **Bookings tab:** forward a flight or hotel email, watch the AI pick out the details, then tap Add to trip.
- **Bookings and the plan work together:**
  - The trip dates stretch to the return flight, with an Undo.
  - Day 1 sightseeing starts about 1h45m after landing.
  - The departure day is kept free.
  - Auto-Plan re-runs around the new bookings.
  - The hotel pin turns green and takes the hotel's name.
- **Directions:** every stop and every booking (hotel, airport) has a Directions button. It shows the steps from your location and has an "Open in Google Maps" link.
- **Food nearby:** lunch and dinner stops open Google and Tabelog sample cards.

## Run it

Open `index.html` in a browser (double-click it). No install.

## Try this order

1. Tap **Smart Auto-Plan**.
2. Open **Bookings** and import the flight email, then the hotel email. Watch the dates change and the plan update.
3. Tap **Directions** on any stop, then **Lunch nearby** on Tsukiji.

## What is fake

Everything listed in the two earlier MOCKUP.md files is still fake here: the hand-drawn map, the formula-based times and fares, the k-means optimizer, the parser that only knows the two sample emails, the sample routes from Shinjuku Station, and the made-up restaurants. The Google Maps link is real.
