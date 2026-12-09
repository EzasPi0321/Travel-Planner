# Limitations

What the app cannot do yet, or does only partly. Found by using it on a phone and a desktop against a copy of a real
25-day, 155-stop trip. Each entry says what happens, why it matters, and whether it is fixed.

Status: **fixed** (in the working tree or deployed), **open** (still a limit), **by design** (a known trade-off).

## Money

- **Travellers who have not joined could not share costs.** fixed. A group trip of 4 with 2 people in the app split
  every cost two ways. The travellers beyond the members now show as "Traveller 3", "Traveller 4" and can pay and
  share costs.
- **A guest's costs stay with the guest after they join.** open. When Traveller 3 later joins under their own name,
  their earlier costs still read "Traveller 3"; there is no way to hand them over yet.
- **Guest names are numbers.** open. "Traveller 3" cannot be renamed in a group trip (names come from profiles).
- **"Rate of 08/12" could be read as August.** fixed: "rate of 8 Dec".

## Food

- **No Google key meant made-up restaurants.** fixed. The sheet showed four invented "sample" places. It now offers
  searches right around the stop (Ramen nearby, Izakaya nearby…) that open Google Maps there with real places.
- **Tabelog scores are not shown.** by design. Tabelog has no public API and forbids scraping, so the app links to a
  Tabelog search.

## Map and planning

- **Days with no hotel have no ride to the first stop or back from the last.** by design (owner's call, 9 Dec).
- **Settings still offered a "Start from" area that no longer did anything.** fixed: removed, and the note says how
  days start and end.
- **Directions from the wishlist or "What's next" offered "From the hotel" but used the old start area.** fixed:
  it offers today's hotel during the trip, and nothing when there is none.
- **Map tiles are not stored for offline use.** by design. OpenStreetMap asks apps not to bulk-download tiles; the
  browser keeps the ones you have looked at.

## Offline

- **A sheet never opened before failed to load with no signal** (Directions, Add place, Food, Import). fixed: they
  load in the background once the app is idle, so the offline cache has them.
- **Live searches need a signal.** by design: place search, food search, ideas, email import and exchange rates.
  Costs logged offline use the fallback rate and get the day's rate when back online.
- **Directions inside the app are estimates.** by design. Times and fares come from distance; the Google Maps link has
  the real timetable.
- **Google Maps cannot draw transit through several stops.** by design (Google limit). "Walking route" shows the order
  on foot; each stop's Directions gives transit.

## Flights

- **Round trips were named after the connection** ("SYD ⇄ CAN"). fixed in 0a9c97e: "SYD ⇄ HND".

## Group

- **The sharing sheet said "2 people in this trip" on a trip of 4.** fixed: "2 of 4 travellers have joined".
- **Sharing needs the trip server reachable from the internet.** by design. On a laptop-only setup the link opens only
  on that computer; the sheet says how to start the server for friends.

## Keyboard and screen readers

- **Only the mouse lit a stop's pin.** fixed: tabbing into a stop lights its pin too.
- **A stop row itself is not a tab stop.** open, on purpose: 155 extra tab stops would make the list slow to move
  through. Its buttons are reachable and light the pin.

## Phone

- **The list panel covered the map when you swiped up, could not fold away, and lagged on a big trip.** fixed in
  cda0091 and 6002f66.
- **Tapping a stop did not show which pin it was.** fixed in 6002f66: numbers on each stop, tap lights the pin.
