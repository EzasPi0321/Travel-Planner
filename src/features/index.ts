// The registry of optional features. Each lives in its own folder; cutting one is deleting the folder and its line here
// (plus the one place in App.tsx that reads the flag).
export const FEATURES = {
  food: true, // src/features/food: food near a stop, sample ratings
} as const;
