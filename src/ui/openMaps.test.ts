import { describe, expect, it } from 'vitest';
import { appleMapsUrl, googleMapsAppUrl, isIOS } from './openMaps';

describe('opening Google Maps on an iPhone', () => {
  it('OM1 directions keep the destination and every stop in the app link', () => {
    const web = 'https://www.google.com/maps/dir/?api=1&origin=35.1%2C139.1&destination=35.3%2C139.3&travelmode=walking&waypoints=35.2%2C139.2%7C35.25%2C139.25';
    expect(googleMapsAppUrl(web)).toBe('comgooglemaps://?saddr=35.1%2C139.1&directionsmode=walking&daddr=35.2%2C139.2+to:35.25%2C139.25+to:35.3%2C139.3');
  });
  it('OM2 with no origin the app starts from where the phone is', () => {
    expect(googleMapsAppUrl('https://www.google.com/maps/dir/?api=1&destination=35.3%2C139.3&travelmode=transit'))
      .toBe('comgooglemaps://?directionsmode=transit&daddr=35.3%2C139.3');
  });
  it('OM3 a food search stays centred on the stop', () => {
    expect(googleMapsAppUrl('https://www.google.com/maps/search/Ramen/@35.71234,139.79611,17z')).toBe('comgooglemaps://?q=Ramen&center=35.71234,139.79611&zoom=17');
  });
  it('OM4 other links are left alone', () => {
    expect(googleMapsAppUrl('https://www.booking.com/x')).toBeNull();
    expect(googleMapsAppUrl('https://www.google.com/search?q=x')).toBeNull();
  });
  it('OM5 tells an iPhone and an iPad from a Mac and Android', () => {
    expect(isIOS({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', platform: 'iPhone', maxTouchPoints: 5 })).toBe(true);
    expect(isIOS({ userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 5 })).toBe(true);
    expect(isIOS({ userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 0 })).toBe(false);
    expect(isIOS({ userAgent: 'Mozilla/5.0 (Linux; Android 14)', platform: 'Linux armv8l', maxTouchPoints: 5 })).toBe(false);
  });
  it('OM6 Apple Maps directions by train', () => {
    expect(appleMapsUrl({ lat: 35.3, lng: 139.3 })).toBe('https://maps.apple.com/?daddr=35.3,139.3&dirflg=r');
  });
});
