export type ISODate = string; // YYYY-MM-DD
export type HM = string; // HH:MM

export interface LatLng { lat: number; lng: number }

export interface Place extends LatLng {
  id: string;
  name: string;
  city?: string;
  area?: string;
  /** minutes to spend there */
  dur: number;
  /** opening and closing time, HH:MM; missing means open all day */
  open?: HM;
  close?: HM;
  /** weekdays it is closed, 0 = Sunday */
  closedDays?: number[];
  closedNote?: string;
  /** a good stop for a meal at this time */
  meal?: 'lunch' | 'dinner';
  /** best visited early */
  morning?: boolean;
  /** entry fee per person in yen, 0 or missing when free */
  fee?: number;
  custom?: boolean;
  /** a set time: the visit must start at this date and time */
  fixed?: { date: ISODate; time: HM };
  /** booked ahead: the set time is on a ticket or reservation, so it shows as one */
  booked?: boolean;
  /** this stop has to be reserved (a ticket, a table, a seat): shown in the Bookings tab */
  reservation?: Reservation;
  /** a ride, ferry or boat trip that lets you off at the next stop: no journey is worked out after it */
  carries?: boolean;
}

export interface Reservation {
  kind: 'ticket' | 'meal' | 'ride';
  status: 'todo' | 'booked';
  /** confirmation or booking number */
  ref?: string;
  pin?: string;
  /** when booking opens, in words: "10 Feb 2027, 10:00 JST" */
  opens?: string;
  /** anything to remember when booking: "4 people", "ask about wetsuits" */
  note?: string;
  /** the page to book it on */
  url?: string;
}

export type EventType = 'arrive' | 'depart' | 'checkin' | 'checkout';
export interface BookingEvent {
  type: EventType;
  date: ISODate;
  time: HM;
  where: string;
  pos?: LatLng;
  /** a flight's terminal at this end, as on the ticket: "1", "T3", "Domestic" */
  terminal?: string;
}
export interface Booking {
  id: string;
  kind: 'flight' | 'hotel';
  title: string;
  ref?: string;
  price?: string;
  detail?: string;
  /** a hotel's street address, shown at the top of each day you stay there */
  address?: string;
  /** the same address in Japanese, to show a taxi driver */
  addressJa?: string;
  /** the booking site's PIN for this booking (asked for with the booking number at check-in) */
  pin?: string;
  events: BookingEvent[];
  /** in a group trip, the members on this booking (a flight); unset means everyone */
  who?: string[];
}

/** An idea the traveller passed on. Kept with the trip so the same idea, and ideas like it, are not suggested again. */
export interface NotInterested { name: string; city?: string; kind?: string; reason?: string }

export interface Trip {
  version: 1;
  name: string;
  start: ISODate;
  end: ISODate;
  travellers: number;
  places: Place[];
  /** place ids per day; a place not in any day is in the wishlist */
  days: Record<ISODate, string[]>;
  wishlist: string[];
  /** place ids Auto-Plan could not fit */
  unplaced: string[];
  /** why Auto-Plan could not fit each unplaced place */
  unplacedWhy?: Record<string, string>;
  bookings: Booking[];
  /** where you sleep by default; routes start and end here unless overridden for a day or a hotel is booked.
   *  With none, each day starts at its first stop and ends at its last. */
  base?: LatLng & { name: string };
  /** optional per-day base (e.g. Kyoto hotel on days 3-5 of a multi-city Japan trip) */
  dayBases?: Record<ISODate, LatLng & { name: string }>;
  /** 0 fastest, 1 balanced, 2 cheapest */
  weight: 0 | 1 | 2;
  planned: boolean;
  /** cities the traveller wants to visit; Claude suggests places in and near them */
  cities?: string[];
  /** ideas the traveller passed on for this trip */
  notInterested?: NotInterested[];
  /** stops someone put on a day by hand: Auto-Plan keeps them on that day when it plans again */
  pinned?: Record<string, ISODate>;
  /** a name someone gave a day, like "Kyoto" or "Disney day": shown as "Day 8 · Kyoto" */
  dayLabels?: Record<ISODate, string>;
  /** a free note for a whole day ("JR pass from Shinjuku, cash for the onsen"), not tied to one stop */
  dayNotes?: Record<ISODate, string>;
  /** when days start ("08:00"); 9:00 if unset */
  dayStart?: HM;
  /** a start time for one day, over dayStart */
  dayStarts?: Record<ISODate, HM>;
  /** days Auto-Plan leaves exactly as they are: their stops and order stay, and it adds nothing to them */
  lockedDays?: Record<ISODate, true>;
  /** the arrangement before Auto-Plan last ran: the baseline for savings, and what Undo restores */
  before?: { days: Record<ISODate, string[]>; wishlist: string[]; unplaced: string[] };
}
