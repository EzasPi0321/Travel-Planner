// The registry of optional features. App.tsx imports features only from here.
// To turn one off, set its flag to false. To remove it, delete its folder and its two lines below.
import { FoodSheet as Food } from './food/FoodSheet';
import { ExpensesPane as Expenses, clearWallet } from './expenses/ExpensesPane';
import { downloadIcs as Ics } from './calendar/ics';
import { Checklist as Todos, clearTodos } from './checklist/Checklist';
import { DatePoll as Poll } from './datepoll/DatePoll';
import { googleMapsDayRoutes as gmapsDayRoutes, WAYPOINTS_DESKTOP, WAYPOINTS_PHONE, googleMapsDayUrl as gmapsDayUrl, formatTripItinerary as fmtItinerary, plainTripItinerary as plainItinerary, downloadItinerary as dlItinerary } from './export/routeExport';
import { printItinerary as printIt } from './export/printItinerary';
import { suggestFromCatalogue as suggestCat, aiPlaceSuggestions as aiSuggest } from './suggest/placeSuggest';
import { CityIdeas as Ideas } from './suggest/IdeasPanel';
import * as Post from './suggest/fromPost';

export const FEATURES = {
  food: true, // food near a stop, Google ratings from the trip server
  expenses: true, // Money tab: shared costs in yen, AUD or USD, settle up
  calendar: true, // Add to calendar: the plan as an .ics file
  group: true, // Plan with friends: share link, profiles, change log sync (src/collab)
  talk: true, // comments on places in a group trip (src/features/talk)
  checklist: true, // "Before you go" checklist on the Bookings tab, shared in a group (src/features/checklist)
  datePoll: false, // off at the owner's request. "When can everyone go?" date availability poll in GroupSheet (src/features/datepoll)
  exportRoute: true, // Multi-stop Google Maps route & itinerary copy (src/features/export)
  exportPdf: true, // Printable itinerary to save as PDF and share (src/features/export/printItinerary.ts)
  placeSuggest: true, // Curated + optional AI place suggestions in AddPlaceSheet (src/features/suggest)
  cityIdeas: true, // List cities, Claude suggests places for the trip dates; Not interested steers later ideas (src/features/suggest/cityIdeas.ts)
  fromPost: true, // Add place: Claude lists the places in a screenshot or caption (src/features/suggest/fromPost.ts, src/ui/usePost.tsx)
} as const;

export const FoodSheet = FEATURES.food ? Food : null;
export const ExpensesPane = FEATURES.expenses ? Expenses : null;
export const downloadIcs = FEATURES.calendar ? Ics : null;
export const Checklist = FEATURES.checklist ? Todos : null;
export const DatePoll = FEATURES.datePoll ? Poll : null;
export const googleMapsDayUrl = FEATURES.exportRoute ? gmapsDayUrl : null;
/** a day's route as one or more Google Maps links: phones take fewer stops per link (3 between the ends, not 9) */
export const googleMapsDayRoutes = FEATURES.exportRoute ? gmapsDayRoutes : null;
export { WAYPOINTS_DESKTOP, WAYPOINTS_PHONE };
export const formatTripItinerary = FEATURES.exportRoute ? fmtItinerary : null;
export const plainTripItinerary = FEATURES.exportRoute ? plainItinerary : null;
export const downloadItinerary = FEATURES.exportRoute ? dlItinerary : null;
export const printItinerary = FEATURES.exportPdf ? printIt : null;
export const suggestFromCatalogue = FEATURES.placeSuggest ? suggestCat : null;
export const aiPlaceSuggestions = FEATURES.placeSuggest ? aiSuggest : null;
export const CityIdeas = FEATURES.cityIdeas ? Ideas : null;
export const fromPost = FEATURES.fromPost ? Post : null;

/** Clear what features store when the user starts a fresh trip. */
export function resetFeatures() { clearWallet(); clearTodos(); }
