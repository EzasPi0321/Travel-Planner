# Booking import + directions: mockup

**UNREVIEWED.** This is a mockup: no judge has looked at it.

## The idea

Each trip gets its own email address. You forward a flight or hotel confirmation to it, the AI reads it, and the bookings appear on the right days. The trip dates stretch to fit. Every place in the itinerary has a Directions button that shows how to get there from where you are, plus a one-tap hand-off to Google Maps.

## The question

Does forwarding a booking email feel like magic: the flight and hotel fill themselves in, the trip dates get set, and directions are one tap away?

## Verdict: holds

Watching the email's key details light up while the booking card fills in makes the AI step easy to trust. The banner "Your return flight is on Thu 10 Dec, so the trip now ends that day" is what makes it feel smart instead of just tidy. Directions are clear: a door-to-door time, the IC card fare, and line-colored steps.

## Run it

Open `index.html` in a browser (on Windows, double-click it). No install and no server.

## Check these three things

1. The trip starts as Mon 7 – Wed 9 Dec. Tap **Import** on the Southern Cross Air email and watch the fields light up, then tap **Add to trip**. The flight lands on Day 1, and the end date moves to Thu 10 Dec with an Undo link.
2. Import the hotel email. Check-in goes to Day 1 at 15:00 and check-out to Day 4 at 11:00.
3. Tap **Directions** on any stop. You'll see the steps from your location; **Open in Google Maps** opens real transit directions to that place.

## What is fake

- **The "AI":** fixed patterns written for these two sample emails. Pasting another email does nothing; the paste button is dead. The confidence percentages are made up.
- **The forwarding address and inbox:** both emails are already in the inbox. No real mail is received.
- **Companies and bookings:** Southern Cross Air, Hotel Kiri, the booking codes, prices and the address are all made up.
- **Directions:** hand-written sample routes from Shinjuku Station. "Use my real location" reads your GPS position but doesn't change the route. Fares and times are approximate.
- **The Google Maps link is real.** It uses the public `maps/dir/?api=1` URL format with the place's coordinates and starts from the phone's own location.
- **Not built:** drag-and-drop, editing or deleting a booking, saving, or more than one trip.

## Replace before building properly

- "Google Maps" appears only as link text. No logos or art are used, and all fonts are system fonts.
- The train line colors are approximations of the real lines' colors, typed in by hand. Check them before using them.
- Place coordinates are approximate.

## Paste after `100x` to build it properly

Build booking import and directions for the Travel Planner, as an Expo (web + iOS + Android) app with a FastAPI backend. Give each trip a unique inbound email address (for example via an inbound-mail webhook such as Postmark or SendGrid). Parse forwarded flight, hotel, train and activity confirmations, including PDF attachments, with an LLM that returns JSON matching a fixed booking schema, plus a confidence score for each field. Show the moment from the mockup: the email's source text is highlighted next to each extracted field, then "Add to trip" places the bookings on the right days and stretches the trip dates to fit, with Undo. Let users correct any field before saving. Add date range selection. Give every location a Directions button that uses the device's location and the Google Routes API (transit mode) for steps, times and fares, with an "Open in Google Maps" deep link.
