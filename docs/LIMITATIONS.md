# Limitations

What the app cannot do yet, or does only partly. Found by using it on a phone and a desktop against a copy of a real
25-day, 155-stop trip. Each entry says what happens, why it matters, and whether it is fixed.

Status: **fixed** (in the working tree or deployed), **open** (still a limit), **by design** (a known trade-off).

## Money

- **Travellers who have not joined could not share costs.** fixed. A group trip of 4 with 2 people in the app split
  every cost two ways. The travellers beyond the members now show as guests and can pay and share costs.
- **A guest's costs stayed with the guest after they joined.** fixed. Under Money, Names and rates, the friend who
  was a guest taps "These are mine" and that guest's costs become theirs, for everyone.
- **Guests could not be named, and their names shifted when a friend joined** ("Traveller 3" became "Traveller 4").
  fixed: guests are "Guest 1", "Guest 2", anyone in the group can rename them, and a guest keeps its name and costs
  when someone else joins. A guest who owes money now also shows in the settle-up warning before removing someone.
- **"Rate of 08/12" could be read as August.** fixed: "rate of 8 Dec".

## Food

- **No Google key meant made-up restaurants.** fixed. The sheet showed four invented "sample" places. It now offers
  searches right around the stop (Ramen nearby, Izakaya nearby…) that open Google Maps there with real places.
- **The food sheet said "Food near Dinner"** for a meal placeholder, and opened with a note about Google ratings even
  when it had none. fixed: "Food near Asakusa", and the ratings note shows only when there are ratings.
- **Tabelog scores are not shown.** by design. Tabelog has no public API and forbids scraping, so the app links to a
  Tabelog search.

## Map and planning

- **"Ideas for your cities" offered Kusatsu and Fujisawa but not Osaka**, where the trip spends four days: it took the
  first four cities in the order places were added. fixed: the cities with the most stops come first.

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
- **On an iPhone, Google Maps opened with no destination** (Safari and Brave asked "open in the app?", and the app
  came up empty). fixed, not yet tried on a real iPhone: on iOS every Google Maps link opens the app through its
  own link (comgooglemaps://), which carries the destination and stops, and falls back to the web page when the app is
  not installed. The Directions sheet also offers Apple Maps on iPhone.
- **The walking route sent stop names for Google to look up**, and a name Google could not match arrived empty.
  fixed: every route point is sent as coordinates.
- **Phones take only 3 stops between the ends of a Google route, the app sent up to 9.** fixed: on a phone a long day
  comes as parts that share their end stop ("Walking route 1–5 · 5–9"), so no stop is dropped.
- **A walking route could cross a long ride** (Day 7 walked from Ueno to Kusatsu). fixed: routes break wherever two
  stops in a row are over 15 km apart.
- **The leg after a booked ride kept the long-distance fare** ("express 0 min · ¥5,730" under a booked train, on a day
  that was otherwise all walking). fixed: the hop after a booked ride is local, with no long fare, and no leg when the
  ride covers the whole way.
- **Google Maps cannot draw transit through several stops.** by design (Google limit). "Walking route" shows the order
  on foot; each stop's Directions gives transit.

## Flights

- **Round trips were named after the connection** ("SYD ⇄ CAN"). fixed in 0a9c97e: "SYD ⇄ HND".
- **A connection took three rows in the day** (land at CAN, fly out of CAN, land in Tokyo). fixed: one "Change
  planes at CAN · CZ385 leaves 08:50, 3h 45m later" row, then the landing. The printed and text itineraries say the
  same.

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

## Screens (round 2, 9 Dec)

- **Four rows of controls above Day 1 on a phone.** fixed: one row (Auto-plan, Add place) and a folded "Pace,
  calendar and itinerary" line; the pace switch sits at the top only before there is a plan.
- **"Smart Auto-Plan" was the loudest button on a trip already planned by hand.** fixed: a quiet "Auto-plan".
- **Setup words (API keys, .env) shown to everyone.** fixed: Settings folds both keys into "Your own API keys,
  optional"; the hotel list no longer offers "Link Claude key"; the ideas note names Settings, not files.
- **A 4-flight booking filled the Flights tab.** fixed: one line per flight, the flight number once, the rest folded
  under "3 more flights".
- **Small tap targets.** fixed: every text link gets a finger-sized hit area on touch screens, layout unchanged.
- **Day start showed "04:30 PM" on 12-hour phones.** fixed: a 24-hour list, 05:00 to 18:00 in quarter hours.
- **"Balanced" read as part of the dates.** fixed: the date line shows only dates.
- **Pins on top of each other on the all-days map.** fixed: crowded pins shrink to dots in the colour of their city (of their day, with one day picked); zooming
  in brings the numbers back.
- **No quick way to today on a long trip.** fixed: a "Today" chip during the trip.
- **The hotel form stayed open after leaving Bookings.** fixed: leaving the tab closes it.
- **"Open on Sat" tags on stops with nothing wrong.** fixed: removed; tags only show something to act on.
- **A day's ⋮ menu listed 24 "Swap with Day N" lines** on a 25-day trip, longer than a phone screen. fixed: one
  line, "Swap with another day…", which opens the list of days.
- **Scrolling a long day lost which day you were in.** fixed: a day's header stays at the top of the list while you
  are in that day, under the "what's next" row during the trip. Jumping to a day from a map chip no longer hides it
  under that row.
- **Travellers stopped at 12.** fixed: up to 30.
- **Day headers differed by name length** (Start and ⋮ on the title line for short names, wrapped under for long ones).
  fixed: every day has the title with ⋮ at its right, then "Start 08:30 · travel" on the line below.
- **Start time and stop lengths showed in bigger text than their line on phones** (phones force 16px in form
  fields). fixed: they show as text the size of the line, with the picker invisibly over it.


## Speed (round 3, 9 Dec)

Measured on the 25-day, 134-pin trip at phone size (desktop CPU; a phone is several times slower).

- **Every change rebuilt all map pins.** Changing a stop's length meant four ~180 ms freezes; lighting a pin or tapping a
  day chip rebuilt them too. fixed: pins are kept and updated in place, and routes redraw only when they change. A
  length change and a stop tap now cause no freeze; a day chip went from ~460 ms to none.
- **Every tab switch redrew all 134 stops** (their ⋮ menu and votes), because the group's shared data was rebuilt on
  every render. fixed: it changes only when the group does. Tab switches went from ~190 ms to none.
- **Coming back to Plan rebuilt the whole list** (~340 ms) and lost your place. fixed: the list stays built while
  another tab is open; back to Plan now takes ~50 ms and keeps where you were.
- **Hidden pickers and menus filled the page** (1,325 start-time options, 230 menu lines). fixed: built only when you
  reach for them. 7,494 page elements down to about 5,600.
- **The app was one 2.4 MB script.** fixed: the list loads first (1.1 MB), the map follows, and the backup map
  (Leaflet, for phones without WebGL) loads only on such a phone.
- **Close and delete buttons were a typed ×** that each phone's font drew differently. fixed: the same X icon as the
  rest of the app.
- **A booked ride showed as a dotted walk on the map** (Fuji → Shinjuku on Day 21) when it covered the whole way to the
  next stop. The leg was swapped for "no leg", which counts as walking. fixed: it keeps the ride's own mode, so the map
  draws a solid ride line, with no time or fare and no leg row. No walking leg over 5 km is left in the trip.

## Folio redesign and cleanup (10 Dec)

- **The JR folio look** (warm paper, timetable-style plan, JR line colours) replaces the neutral theme. Measured at
  phone size on the 25-day trip, it loads and responds like before: first paint about 0.5 s, no freezes on tab
  switches, day chips or length edits, and the same four Figtree font files.
- **The old neutral theme was still bundled** after the switch. fixed: removed (`astryx theme remove neutral`).
- **Dead code.** fixed: removed 8 unused functions and constants (`fmtLong`, `forwardEmailToSync`, `fromYen`,
  `spotsNear` with its made-up restaurant list, `JAPAN_AIRPORTS`, `UNEVEN`, and the `ISwap` and `IBowl` icons) and 35
  style rules for parts the app no longer draws (the old hand-made menus, map key, start row, checklist add row,
  swap animation and day-name button).
- **Looked at, not changed:** zod's smaller "mini" build saved under 1 KB compressed, because the bundler already
  trims zod, so the shared change rules stay as they are. The Claude library already loads only when used, and
  `@stylexjs/stylex` is required by the design library.
- **Tapping a stop left the day filter where it was** (often "All days"), so the map showed every route around the
  stop. fixed: a tap switches the filter to that stop's day, the chip slides into view, and the map goes to the stop.
  A second tap turns the pin's highlight off and keeps the day; a wishlist stop leaves the filter alone.

## Phone taps (10 Dec)

- **Tapping the middle of a stop often opened its length picker** ("1h 00m ⌄" sits under the name, with an invisible
  hit area 8 px around it). fixed: on a touch screen the length is plain text, and the stop's ⋮ menu has
  "Time here · 1h 00m…", which opens a sheet of lengths in big buttons. A tap on the text now selects the stop like
  the rest of the row. A mouse keeps the inline picker.
- **A tap on a stop's vote count toggled your vote for the whole group.** fixed: on a touch screen the count is
  shown as text; voting stays in the ⋮ menu.
- Looked at, not changed: removing a flight has Undo; the who-is-on-this-flight pills are labelled toggles on a card
  with nothing else to tap; Directions and ⋮ are 32 px with an enlarged hit area.
- **Writing a day note on a phone was cramped** (screenshot from an iPhone, 10 Dec): the box opened in the middle of
  the list and the keyboard and its ˄ ˅ ✓ bar covered half of it, with no visible way to save. The app never scrolls
  the page, so the browser could not lift the box above the keyboard. fixed: on a touch screen "Add a note" and
  tapping a note open a "Note for Day 3" sheet with a 16px box (iOS does not zoom) and a full-width Save button.
  Closing it any way keeps what was typed; clearing the text removes the note. Every bottom sheet now sits on top of
  the keyboard (`src/ui/keyboardInset.ts` tracks its height), which also helps the comment box. A mouse keeps the
  inline box.
- **Voting removed** (owner's call, 10 Dec): no vote item in a stop's menu, no vote counts under stops, and the
  comments sheet no longer lists who wants to go. The group's data still accepts the `vote` change, so an older copy
  of the app on someone's phone is not refused by the server; nothing shows it.
- **Menus opened from inside a day had their title pushed against the left edge** on phones: the day header's
  style (`.day h3`, with negative margins for the pinned header) also hit the menu's own heading. fixed: those rules
  now apply only to the day's own header (`.day > h3`).
- **Nothing said you were running late or had to leave for a ticket** (owner's ask, 10 Dec). Added to the Now/Next
  row during the trip (`src/plan/onTheDay.ts`, tests OD1–OD6):
  - *Leave by* countdown for today's next ticketed stop (ride + 10 min to find the entrance) or departing flight
    (3 h before). Shown from 3 h before; amber from 45 min, red from 10 min; once passed it says when you would
    arrive leaving now.
  - *Running late*: the app does not track location. It goes by the phone's clock against the plan: once you are
    5 min past when you should have left a stop, it asks "Still at X?" with +15/+30/+60 min (the stop runs longer and
    the rest of the day moves; ticketed stops keep their time; Undo) or "I've left" (remembered for the day on that
    phone). At a stop that is still on time, a "Running late?" link offers the same.
  - Not offered when the next stop has a ticket: its time cannot move, and the planner would start the morning
    earlier instead. The red countdown says it.
  - `?now=2027-03-15T11:40` in the address previews any day and time.
  - Phone sizing: the four answers are one row of 44px buttons with "I've left" solid; text is 14px; the countdown
    once late reads "Ticket 12:00 · leave now, there 12:06 (6 min late) · walk 8 min" so it fits two lines.
- **Phone pass, 10 Dec:**
  - The list started a quarter of the way down the screen: day chips, the sheet handle, the trip title block and the
    tabs all stayed pinned. fixed: once a list is scrolled past ~100px the title block folds away (back near the top,
    or on switching to a tab that is at its top); the list gains ~75px.
  - Small targets, fixed to 44px on touch screens: the Plan/Flights/Bookings/Money tabs (were 32px), the pace switch
    (24px), Export (28px), the trip dates button (19px, now an enlarged tap area), the Bookings Find/Add buttons
    (30px); day headers are at least 36px.
  - Checked, no change needed: every text box is 16px (no iPhone zoom on focus).
- **During the trip, 10 Dec (owner's picks 1, 2, 3, 5):**
  - *Planning tools in the way.* Auto-plan, Add place, pace, Export and the hotel finder sat above the day every
    day, and one stray tap on Auto-plan could reshuffle the trip. fixed: from the first day of the trip they fold
    into one "Plan tools" line (44px) above the Now/Next row; before the trip nothing changes.
  - *"Day N no longer works" sat at the top of the whole list.* fixed: it shows under that day's own header, with
    Re-plan.
  - *"I'm here"* (new, `nearestStop`/`hereStatus`/`hereText` in `src/plan/onTheDay.ts`, tests OD7–OD8): one tap
    asks the phone for its location once (nothing tracked), matches it to today's stops (within 400 m, or the
    phone's accuracy up to 1.5 km), marks earlier stops left, and says "At X, 75 min ahead of the plan" / "on time:
    leave at 15:24" / "15 min behind", or how far the nearest stop is. When behind, it asks the push-back question
    for that stop, and the row's heading follows where you are, not the clock. Location blocked: says how to allow
    it. The message fades after 10 min, on "I've left" or on a push-back.
  - *No signal, checked:* with the server off, a reload still opens the trip (all days, Now/Next, every tab, the
    Directions sheet) and says changes are saved on the phone. Not covered: map tiles come from OpenFreeMap, so the
    map behind the pins will be blank without signal; Google Maps directions need signal (or its own offline maps).
- **Phone and desktop pass, 10 Dec (owner's picks 4, 6):**
  - *The move menu listed all 25 days,* a long scroll on a phone. fixed (`src/plan/moveTargets.ts`, tests
    MT1–MT4): it lists the day before and after, and the days in the stop's own city, at most six; every other day
    is under "Other days" (a drilled-in list with Back on a phone, a flyout on a laptop). Trips of up to 7 days list
    every day as before.
  - *Desktop map framing:* today's route ran off the left edge, because a train leg bends through stations past the
    pins. fixed: the map fits the day's route lines as well as its pins, with 72px of room from the edges on a
    laptop (phone padding unchanged).
  - Seen, left for the owner: about 10 travel legs are saved as stops named "TO BOOK · …", so the leave-by countdown
    on travel days works from the arrival, and no list gathers what is still to book. The owner will replace them
    once the trains, ferries and flights are booked.
- **Ship test, round 11 (10 Dec), judge said not ready; fixed:**
  - *Re-plan from a day's warning re-planned all 25 days* and dropped hand-placed stops (the Zamami ferry, the rental
    car), while its confirm promised they stay. fixed: the warning names the stop that breaks the day and offers
    "Re-order this day", which re-orders that day only, keeps the stops already done today, and drops nothing
    (`replanDay`, tests R11-1/2). The trip-wide re-plan's confirm now lists the stops that would leave the plan.
  - *Flying days said "Today is done"* and never showed the flight countdown. fixed: "Still today · Flight CZ302 from
    Sydney (SYD) at 22:05" and the leave-by line.
  - *"I'm here" froze the Now row for the day.* fixed: a check-in counts for 90 min at most and not past the stop
    after it; then the clock decides again.
  - *Undo and confirm banners were hidden on a scrolled phone* (inside the folding title). fixed: they sit above the
    tabs, outside the fold.
  - *The PDF was 4 hidden taps deep during the trip.* fixed: "PDF & share" beside "Plan tools", PDF first.
  - *A lunch break before "Nishiki Market food crawl (lunch)".* fixed: names with "(lunch)" or "· lunch" are lunch.
  - *Move menu offered days already lived.* fixed: they go under "Other days".
  - *PDF said SYD ⇄ CAN, the app SYD ⇄ HND.* fixed in the PDF and .md.
  - Deferred: pinned day header height at 320px; server-side stop length checks (0 accepted, Edit caps at 600 min);
    a fresh screen matrix; swap and "every day" still offer past days.
- **iPhone directions (10 Dec, owner's pick):** Apple Maps is now the first, solid button and Google Maps sits beside it;
  the sheet's small print names both on an iPhone. Other phones and laptops still get one Google Maps button.
- **Stop menu (10 Dec, owner's call):** "Earlier in the day" and "Later in the day" removed; the owner would not use
  them. Order within a day now changes by dragging (laptop), "Re-order this day" on a broken day, or Auto-plan.

- **Phone map top (fixed):** the day chips' bigger tap areas stuck out of their row, so the row could be dragged up and down and the chips ended up half hidden. The row now scrolls sideways only. On notched iPhones the chip row now sits below the clock, and the strip under the clock is solid paper, so iOS's blur at the top edge has no map to smear. Not checked on a real iPhone: the desktop browser has no notch.

- **UX audit fixes (15 Dec):**
  - **Personal link and invite sheets:** Escape or a tap outside no longer throws the trip link away; you leave only by a named button ("Not you? Join as someone else", "Not now, open my own trip").
  - **Place form:** it lists only what is still missing, including a stop length outside 10 minutes to 10 hours. The server now refuses a stop shorter than 5 minutes.
  - **Touch screens:** icons and chips answer a 44px thumb.
  - **Grey text:** darkened from #736E65 to #625D55 in the theme, now at least 4.5:1 on every tinted row.
  - **Small type:** none below 11px.
  - **Chat box:** shows the same focus ring as the other boxes.
  - **Search:** one no-results message with an "Add as a custom place" button.
  - **Hotel finder:** says what to do when it has nothing to suggest.

- **Information presentation fixes (15 Dec):**
  - **Flight card:** now leads with cities ("Sydney ⇄ Tokyo") and "4 flights · total A$934.02", then one timetable row per flight. A "+1" marks a next-day landing. Airport codes are named once underneath, with the booking reference. On a phone the flight numbers move into that line, so each row stays one line.
  - **Lengths of time:** written one way everywhere ("45 min", "1h", "2h 05m").
  - **Prices:** read from a booking show as A$ / US$ / ¥.
  - **Day header:** travel time is no longer bold.
  - **Stop numbers:** outlined, and filled only when that stop is picked.
  - **Set time:** "Ticket for 12:30" / "Set for 12:30", with a date only when it is another day.
  - **Wording:** plainer exchange-rate note; "Hotels and stays".

- **Domestic flights (18 Dec):**
  - **Fixed:** a flight with both ends in Japan (Haneda → Naha) was treated like the flight home. Adding one to the Flights tab emptied its day ("nobody in the group is here") or squeezed it to nothing. Now such a hop shows on its day but doesn't start or end the day. Only the flight into Japan and the flight home do that. The "Who lands and leaves when" panel skips such hops too, so someone on domestic flights only no longer shows as landing in Japan on that day. Test: `src/plan/domesticHop.test.ts`.
  - **Flights drive the day:** the first stop on the far side of a booked domestic flight starts once it lands, plus the ride from the airport. The ride to the airport counts in the day's travel. A stop before the flight that runs past 30 minutes before take-off shows "Too late for your flight". Separate flight stops on those days are no longer needed.
  - **Still true:** the planner sends you to the airport for a domestic flight 30 minutes before take-off, not 1.5 hours. The extra time comes from the stops you plan, like the 16 and 20 Mar check-outs.

- **Long stop names (18 Dec):**
  - **Fixed:** a stop name over 120 characters looked saved in the edit sheet, but the trip never stored it. This happened with names already longer than the limit, which the box shows in full. The sheet now shows a count from 100 characters ("135 / 120", in red when over), says "Still needs a shorter name", and greys out Save until it fits.

## Functional audit, 22 Dec 2026

- **Typing a trip date could empty the plan.** fixed. A date box sends a value for every key, so typing a year moved the
  trip to year 0002 on the way and took every stop off its day. Dates now apply when you press Enter or leave the box,
  dates over 30 days are refused, and if stops would lose their day the app says how many and asks first. Undo works.
- **Saving a trip of your own doubled bookings that had no reference.** fixed: the server takes the trip as it is sent,
  and keeps only the emailed bookings this device has not seen yet.
- **A group edit to something a friend had removed was sent again every 3 seconds, for ever.** fixed: it is refused
  once, and the app says which stop, booking or cost it was.
- **Changes to a booking were dropped in a group trip.** fixed: they are shared like any other change.
- **Flights and hotel stays could not be changed**, only removed and added again. fixed: a pencil on each card. The
  price, PIN, address and who is on it stay.
- **There was no way back to an earlier version.** fixed. Admins see "Earlier versions" in Plan with friends, with what
  would change before they choose. Costs, comments and votes stay as they are. A restore can be undone.
- **Two devices with the same solo trip overwrote each other.** fixed: both sets of changes are kept. If both change the
  same thing, the device that saves last wins. A device's very first save after this update is still taken as it is,
  because it has no earlier copy to compare with.
- **A second flight with the same booking reference was skipped as a copy.** fixed: only the same flights are a copy.
- **Moving the trip's dates left stops placed by hand on the old dates**, so Auto-Plan moved them. fixed.
- **After midnight the app forgot a night out that was still going**, and the calendar export ended it at 23:59. fixed:
  at 00:30 "What's next" still shows the club, and the calendar runs into the next day.
- **A cost could not be changed or given a date**, and before 9 am in Japan it was dated the day before. fixed.
- **Every change downloaded a list of every change ever made.** fixed: only the newest 400 are sent, compressed.

## Map blank on the first open, 22 Dec 2026

- **The map stayed blank when the app was first opened on a phone, until it was closed and opened again.** fixed, not
  yet tried on a real iPhone. The map asked for its tile index, its tiles and its worker once, at the start, and never
  again, so a phone whose connection was not up yet lost it for the whole session. Now each is asked for again (after 1,
  2, 4 seconds, up to 30, and at once when the signal or the app comes back), the "Map paused" screen for map code that
  did not download tries again by itself, and a saved copy of the index is used when the network is slow. The corner of
  the map says "Loading map…" meanwhile. The plain backup map is now only for phones that cannot run the main one.
  Not covered: a single tile whose request never answers waits for the browser to give up on it.

## On-trip phone audit, 25 Dec 2026

All 18 findings fixed, checked on a simulated iPhone with its clock set to trip days. Not yet tried on a real iPhone.

- **Directions started from where the plan said you should be.** fixed: during the trip they start from the phone. The
  stop before and the hotel are one tap away in the sheet.
- **Flight days raised a false alarm three hours before a domestic flight.** fixed: be at the airport 90 minutes before
  a flight inside Japan and 2 hours before one abroad, leaving in time for the ride. The app cannot know whether you
  have left, so this never says you are late. An airport it cannot place still gets 3 hours.
- **Boats, buses and trains you change between counted a journey twice.** fixed for rides named "A → B" and for a stop
  ticked "Lets you off at the next stop". A boat with neither still gets a guessed ride after it.
- **No address for a taxi.** fixed: "Taxi address" shows it large, in Japanese once someone adds it to the stay. The app
  does not translate addresses.
- **Leave times, long names, tomorrow's start and the end of the trip.** fixed: the time comes first, a free day shows
  the next flight, and "last stop of the trip" is only said when there is nothing left at all.
- **Little room for the plan on a phone.** fixed: on trip days the list opens tall, the card scrolls with it, one line
  stays on top, and stops that are over fold into "2 stops done".
- **Running late** says which set time a push would miss and what to skip, before anything changes. It does not weigh
  opening hours. A day's first stop has no "Running late?": move the day's start instead.
- **Also:** Undo on a day's start time, "Do this next" and "Skip this today" in a stop's menu, "Go to the hotel", booking
  numbers on the stop, terminals on flights, dated day chips, a "You are here" dot, notes that open to read, and a
  half-typed cost kept for 6 hours on that phone.
- Last-train warnings use one general midnight rule, not real timetables.

## Google map loading and the iPhone top blur, 25 Dec 2026

- **Grey Google map (fixed):** Google's map never asks again for tiles it lost, and says "tiles loaded" even when all of them failed. The app now checks that tiles really cover the view (`src/ui/googleTiles.ts`). It refreshes once, then its own map takes over until the app is next opened. The app's own map also stays on screen until Google's first tiles are in. The check looks for Google's tile images on the page: if Google changes how it draws them, the app keeps its own map.
- **"Map still loading… Trying again" that never ended (fixed):** Safari is reported to remember a script that failed to download and fail it again without asking the network, so retrying inside the page can't work. The offline worker now asks again for a lost file before Safari sees it fail, and a second failure opens the page again once the server answers (never while a sheet is open or someone is typing, at most every 20 s).
- **Updates on a weak signal (fixed):** a new version took over even when some of its files had not arrived, and deleted the old ones. Now it takes over only when all of it is on the phone, and the version before it is kept one more round.
- **Blur at the top of the Home Screen app (changed, not checked on a real iPhone):** the strip under the clock from 14 Dec was sized by the safe area, which can be 0 there. There is now a solid bar fixed to the top edge, 36px tall, which iOS should leave sharp, and the day chips start below the blur's reach. iOS gives web pages no switch for this blur. Reports disagree on whether the bar is enough on a page that does not scroll, so the chips were moved as well.
- **How it was tested:** Chromium with an iPhone's screen size, Google's no-key demo map, and tiles dropped, hung or cut briefly. No Safari engine was available, so Safari's rule was imitated.

## Places from a post or screenshot, 25 Dec 2026

Add place → "From a post or screenshot". Code: `src/features/suggest/fromPost.ts`, `src/ui/usePost.tsx`. Turn it off with `fromPost` in `src/features/index.ts`.

- Claude reads up to 4 pictures and a pasted caption and lists the places named, at most 15. Each is looked up on the map, and nothing is added until it is ticked. Position and hours come from the map, never from Claude.
- **A link alone does not work.** Instagram and TikTok pages can't be read from here, and iPhones don't offer web apps in the Share menu. Use a screenshot or the caption.
- **A name can still be wrong.** The post may be vague, or the map may return a namesake. The list says "On the map as …" when the map's name differs, asks "Which one?" for a chain, and leaves out what the map does not know.
- "In your trip" compares names within 1.5 km, so it can miss a stop under another name or flag a near namesake. It only leaves the box unticked.
- Without a Google key that allows Places, the free OpenStreetMap search is used: one place a second, no opening hours.
- Pictures are shrunk on the phone to 1568 pixels on the long side. Small text in a very long scrolling screenshot may not be readable.
- The trip server now lets members send JPEG pictures with the host's Claude key: 4 at most, about 500 KB each, inside the request only (never a web address).
- **How it was tested:** simulated phone and desktop, with stand-ins for Claude and the map search. How well Claude reads real posts was not measured.

## Ease of use: 14 fixes (26 Dec 2026)

- **Opening dates are read from words.** "10 Feb 2027, 10:00", "Feb 10" and "4–6 weeks ahead" work (Japan time; a range counts from its earliest day). Anything else stays as text, under "No opening date given".
- **The reminder is a line on the Plan tab**, from 3 days before a booking opens to 7 days after. The app cannot ring a phone. The calendar file can: a known opening date gets an entry with an alert, a worked-out one ("2 months ahead") does not.
- **Two people with nearly the same name** (Kat, Kate) get "Are you Kate?" when joining. It only asks: two real people can still both join. People already in a trip twice have to be removed by an admin.
- **Travellers cannot go below the number of people in a group trip.** More is fine (someone without the app).
- **Find in this trip** looks at names, areas, cities, dates and booking numbers. It does not read day notes or comments.
- **A stop on the Bookings list has no "Booked ahead" box** in its edit sheet: Bookings is the one place that says whether it is booked.
