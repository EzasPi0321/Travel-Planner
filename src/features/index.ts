// The registry of optional features. App.tsx imports features only from here.
// To turn one off, set its flag to false. To remove it, delete its folder and its two lines below.
import { FoodSheet as Food } from './food/FoodSheet';
import { ExpensesPane as Expenses, clearWallet } from './expenses/ExpensesPane';
import { downloadIcs as Ics } from './calendar/ics';
import { Checklist as Todos, clearTodos } from './checklist/Checklist';

export const FEATURES = {
  food: true, // food near a stop, sample ratings
  expenses: true, // Money tab: shared costs in yen, AUD or USD, settle up
  calendar: true, // Add to calendar: the plan as an .ics file
  group: true, // Plan with friends: share link, profiles, change log sync (src/collab)
  talk: true, // votes and comments on places in a group trip (src/features/talk)
  checklist: true, // "Before you go" checklist on the Bookings tab, shared in a group (src/features/checklist)
} as const;

export const FoodSheet = FEATURES.food ? Food : null;
export const ExpensesPane = FEATURES.expenses ? Expenses : null;
export const downloadIcs = FEATURES.calendar ? Ics : null;
export const Checklist = FEATURES.checklist ? Todos : null;

/** Clear what features store when the user starts a fresh trip. */
export function resetFeatures() { clearWallet(); clearTodos(); }
