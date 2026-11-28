// Dynamic Expo config: injects Google Maps native SDK keys from environment variables
// (EXPO_PUBLIC_GOOGLE_MAPS_IOS_KEY and EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_KEY) without hardcoding secrets in git.
export default {
  expo: {
    name: 'Travel Planner',
    slug: 'travel-planner-japan',
    version: '0.1.0',
    orientation: 'portrait',
    scheme: 'travelplanner',
    userInterfaceStyle: 'light',
    backgroundColor: '#F4EDE0',
    ios: {
      supportsTablet: true,
      bundleIdentifier: 'com.travelplanner.japan',
      infoPlist: {
        NSLocationWhenInUseUsageDescription: 'Used to estimate travel time from your current location.',
      },
      config: {
        googleMapsApiKey: process.env.EXPO_PUBLIC_GOOGLE_MAPS_IOS_KEY || process.env.EXPO_PUBLIC_GOOGLE_MAPS_KEY || '',
      },
    },
    android: {
      package: 'com.travelplanner.japan',
      permissions: ['ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION'],
      config: {
        googleMaps: {
          apiKey: process.env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_KEY || process.env.EXPO_PUBLIC_GOOGLE_MAPS_KEY || '',
        },
      },
    },
    extra: {
      eas: { projectId: '' },
    },
  },
};
