# Architecture

Phase 1 (this repo) is a web app with no server. Phase 2 adds the server, accounts and live data behind the same screens. This file is the plan for both, so the phase 1 code can grow into phase 2 without a rewrite.

## Phase 1, as built

```mermaid
flowchart LR
  subgraph Browser
    UI[React screens<br/>src/App.tsx, src/ui]
    PLAN[Planner, pure functions<br/>src/plan]
    READ[Email reader<br/>src/import/parse.ts]
    AI[Claude reader, optional<br/>src/import/claude.ts]
    STORE[(Browser storage<br/>src/store.ts)]
    UI --> PLAN
    UI --> READ
    UI -. user's own key .-> AI
    UI <--> STORE
  end
  AI -->|HTTPS| ANTH[Anthropic API]
  UI -->|map tiles| OSM[OpenStreetMap tiles]
  UI -->|Open in Google Maps link| GM[Google Maps]
```

- The planner (`src/plan`) is pure: it takes a trip and returns a new one. Tests run it with no screen, clock or network.
- `checkPlan` in `src/plan/autoplan.ts` is the referee: every plan, auto or hand-made, can be checked against the rules.
- Nothing leaves the browser except map tile requests, the Google Maps link the user taps, and (only with the user's own key) the pasted email sent to Anthropic.

## Phase 2, the target

```mermaid
flowchart TB
  subgraph Clients
    WEB[Web and desktop<br/>Expo for web]
    IOS[iOS<br/>Expo]
    AND[Android<br/>Expo]
  end
  subgraph Sync["Local-first sync"]
    LOCAL[(SQLite on device<br/>PowerSync)]
  end
  WEB & IOS & AND <--> LOCAL
  LOCAL <--> PG[(PostgreSQL + PostGIS<br/>Supabase)]
  subgraph API["FastAPI services"]
    OPT[Optimizer<br/>OR-Tools VRPTW]
    ADV[Pass and trade-off advisor<br/>Claude, structured output]
    MAIL[Inbound email parser<br/>webhook + Claude]
    FOOD[Restaurant service<br/>Google Places + licensed scores]
  end
  Clients --> OPT & ADV & FOOD
  MAILIN[Forwarded email<br/>trip-xxxx@trips.app] --> MAIL --> PG
  OPT & FOOD --> REDIS[(Redis<br/>distance and fare matrices)]
  OPT --> ROUTES[Google Routes API<br/>transit times and fares]
  FOOD --> PLACES[Google Places API]
  ADV & MAIL --> ANTH[Anthropic API]
```

## Database schema (phase 2)

PostgreSQL with PostGIS. The phase 1 `Trip` type in `src/types.ts` maps onto these tables one to one.

```sql
create table users (
  id uuid primary key default gen_random_uuid(),
  email text unique not null,
  display_name text,
  home_currency char(3) not null default 'AUD',
  created_at timestamptz not null default now()
);

create table trips (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references users(id),
  name text not null,
  start_date date not null,
  end_date date not null check (end_date >= start_date),
  travellers int not null default 1 check (travellers between 1 and 12),
  base geography(point) not null,          -- where routes start and end
  base_name text not null,
  weight smallint not null default 1 check (weight in (0, 1, 2)), -- fastest, balanced, cheapest
  inbound_address text unique,             -- trip-xxxx@trips.app for forwarded emails
  created_at timestamptz not null default now()
);

create table trip_members (
  trip_id uuid references trips(id) on delete cascade,
  user_id uuid references users(id),
  role text not null check (role in ('owner', 'editor', 'viewer')),
  primary key (trip_id, user_id)
);

create table days (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references trips(id) on delete cascade,
  date date not null,
  unique (trip_id, date)
);

create table places (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references trips(id) on delete cascade,
  google_place_id text,
  name text not null,
  location geography(point) not null,
  minutes int not null check (minutes > 0),
  opens time, closes time,
  closed_weekdays smallint[] not null default '{}',
  meal text check (meal in ('lunch', 'dinner')),
  fee_jpy int
);
create index places_location on places using gist (location);

create table itinerary_items (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references trips(id) on delete cascade,
  place_id uuid not null references places(id) on delete cascade,
  day_id uuid references days(id) on delete set null, -- null = wishlist
  position int,
  locked boolean not null default false,   -- a timed ticket: Auto-Plan may not move it
  fixed_at timestamptz,                    -- the ticket time when locked
  est_cost_jpy int,
  leg_mode text check (leg_mode in ('walk', 'transit')),
  leg_minutes int,
  leg_fare_jpy int,
  leg_polyline text,                       -- from the Routes API
  unique (place_id)                        -- a place is in exactly one spot
);

create table bookings (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references trips(id) on delete cascade,
  kind text not null check (kind in ('flight', 'hotel', 'train', 'activity')),
  title text not null,
  reference text,
  price_amount numeric(12, 2), price_currency char(3),
  source_email_id uuid,
  unique (trip_id, kind, reference)        -- importing twice does not duplicate
);

create table booking_events (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references bookings(id) on delete cascade,
  type text not null check (type in ('arrive', 'depart', 'checkin', 'checkout', 'start', 'end')),
  at timestamptz not null,
  where_text text not null,
  location geography(point)
);

create table expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references trips(id) on delete cascade,
  paid_by uuid not null references users(id),
  amount numeric(12, 2) not null check (amount > 0),
  currency char(3) not null,
  amount_home numeric(12, 2) not null,     -- converted at the rate of the day
  note text,
  spent_on date not null
);
create table expense_shares (
  expense_id uuid references expenses(id) on delete cascade,
  user_id uuid references users(id),
  share numeric(12, 2) not null,
  primary key (expense_id, user_id)
);

create table cached_restaurants (
  id uuid primary key default gen_random_uuid(),
  google_place_id text unique,
  score_source_id text,                    -- licensed score provider's listing id
  name_en text, name_ja text,
  phone_e164 text,
  location geography(point) not null,
  google_rating numeric(2, 1), google_reviews int,
  score numeric(3, 2),                     -- 3.0 to 4.0+, 3.5 and up is top tier
  lunch_band text, dinner_band text,
  opening_hours jsonb,
  fetched_at timestamptz not null default now()
);
create index cached_restaurants_location on cached_restaurants using gist (location);
```

Entity resolution between Google Places and a scored listing: match when the normalised names (kana folded, punctuation and branch suffixes removed) are equal or nearly so, the points are within 60 m (`ST_DWithin`), and the phone numbers agree when both have one. Two of three signals is a match; one is a candidate for review.

## The optimizer

Phase 1 (`src/plan/autoplan.ts`) and phase 2 share the same two stages and the same rules, so the phase 1 tests become the phase 2 acceptance tests.

**Stage 1. Hard rules and day zones.**

1. Free time per day: 9:00 to 21:00, starting 1 h 45 min after a landing and ending 3 h before a departure.
2. Timed tickets are pinned to their day first.
3. The other places are clustered by distance (k-means, k = the number of free days) into day zones, so a day stays in one part of the city.
4. Zones are matched to days to minimise closed-day clashes, distance to that day's tickets and overflow (exact search up to 7 days, greedy beyond).

**Stage 2. Each day in time order.**

1. Build the day greedily: the next stop is the one that keeps every rule (open that day, open at arrival, finishes before closing, back to base before the end of the day, later tickets still reachable) at the least time cost. Morning places are pulled early, lunch spots towards noon, dinner spots after 17:00.
2. Improve with 2-opt: reverse a run of stops when that moves less and still keeps every rule.
3. Leftovers get a second chance on the emptiest day that fits them without pushing anything out. What still does not fit is listed with the reason.

Legs: walk when walking is at least as fast as the train or shorter than the slider's limit (0, 15 or 28 min), never over 40 min. Phase 2 swaps the distance estimates for a Routes API matrix cached in Redis, and stage 2 becomes an OR-Tools VRPTW solve (one vehicle per day, time windows from opening hours, a fixed node for each ticket) with the greedy result as its starting solution.

**The advisor (phase 2).** A Claude call with structured output takes the solved plan and returns: which pass to buy (comparing the day-by-day subway fares with the 24, 48 and 72 hour tickets, as `passAdvice` does now), free museum days and cheaper lunch menus that fall on the plan, and a one-paragraph explanation of the trade-off between the fastest and cheapest versions. It explains and suggests. It never changes the plan itself, so the rules stay with the solver.

## Screens

| | Desktop (over 820 px, and landscape phones) | Phone (portrait) |
|---|---|---|
| Layout | List on the left, map on the right | Map on top, list in a bottom sheet you can pull up |
| Auto-Plan | Button, Fastest / Balanced / Cheapest slider, minutes and yen saved, pass advice | Same, stacked |
| Import | Wide sheet: email on the left with the found text lit up, editable fields on the right | Full-width sheet: email above, fields below |
| Restaurant cards | Google rating next to the Tabelog-style score, 3.5 and up marked top tier | Same |
