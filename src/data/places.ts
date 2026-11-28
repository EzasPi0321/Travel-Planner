import type { Place } from '../types';

// Approximate coordinates, typical opening hours, closed weekdays (0 = Sunday) and adult fees in yen.
// Hours change with seasons and holidays: the app says to check before going.
type Seed = Omit<Place, 'dur'> & { dur?: number };
const P = (p: Seed): Place => ({ dur: 60, ...p });

export const CATALOGUE: Place[] = [
  P({ id: 'sensoji', name: 'Senso-ji', area: 'Asakusa', lat: 35.7148, lng: 139.7967, dur: 75, open: '06:00', close: '17:00' }),
  P({ id: 'skytree', name: 'Tokyo Skytree', area: 'Oshiage', lat: 35.7101, lng: 139.8107, dur: 90, open: '10:00', close: '21:00', fee: 2100 }),
  P({ id: 'kappabashi', name: 'Kappabashi Kitchen Street', area: 'Asakusa', lat: 35.7139, lng: 139.7882, dur: 45, open: '09:00', close: '17:00', closedDays: [0], closedNote: 'Most shops shut Sun' }),
  P({ id: 'hokusai', name: 'Sumida Hokusai Museum', area: 'Ryogoku', lat: 35.6967, lng: 139.8008, dur: 60, open: '09:30', close: '17:30', closedDays: [1], closedNote: 'Closed Mon', fee: 400 }),
  P({ id: 'tnm', name: 'Tokyo National Museum', area: 'Ueno', lat: 35.7188, lng: 139.7765, dur: 120, open: '09:30', close: '17:00', closedDays: [1], closedNote: 'Closed Mon', fee: 1000 }),
  P({ id: 'uenopark', name: 'Ueno Park', area: 'Ueno', lat: 35.7156, lng: 139.7734, dur: 60, open: '05:00', close: '23:00' }),
  P({ id: 'ameyoko', name: 'Ameya-Yokocho market', area: 'Ueno', lat: 35.7101, lng: 139.7745, dur: 45, open: '10:00', close: '20:00', meal: 'lunch' }),
  P({ id: 'yanaka', name: 'Yanaka Ginza', area: 'Yanaka', lat: 35.7276, lng: 139.7663, dur: 60, open: '10:00', close: '18:00' }),
  P({ id: 'nezu', name: 'Nezu Shrine', area: 'Bunkyo', lat: 35.7202, lng: 139.7606, dur: 30, open: '06:00', close: '17:00' }),
  P({ id: 'akiba', name: 'Akihabara', area: 'Akihabara', lat: 35.6984, lng: 139.7731, dur: 90, open: '10:00', close: '21:00', meal: 'lunch' }),
  P({ id: 'kanda', name: 'Kanda Myojin', area: 'Akihabara', lat: 35.7020, lng: 139.7679, dur: 30, open: '09:00', close: '17:00' }),
  P({ id: 'koishikawa', name: 'Koishikawa Korakuen', area: 'Bunkyo', lat: 35.7056, lng: 139.7497, dur: 60, open: '09:00', close: '17:00', fee: 300 }),
  P({ id: 'rikugien', name: 'Rikugien Garden', area: 'Komagome', lat: 35.7330, lng: 139.7466, dur: 60, open: '09:00', close: '17:00', fee: 300 }),
  P({ id: 'palace', name: 'Imperial Palace East Gardens', area: 'Marunouchi', lat: 35.6852, lng: 139.7558, dur: 60, open: '09:00', close: '16:30', closedDays: [1, 5], closedNote: 'Closed Mon and Fri' }),
  P({ id: 'tokyostn', name: 'Tokyo Station Marunouchi', area: 'Marunouchi', lat: 35.6812, lng: 139.7650, dur: 30, open: '07:00', close: '23:00' }),
  P({ id: 'ginza', name: 'Ginza', area: 'Ginza', lat: 35.6717, lng: 139.7650, dur: 90, open: '11:00', close: '21:00', meal: 'dinner' }),
  P({ id: 'kabukiza', name: 'Kabukiza Theatre', area: 'Ginza', lat: 35.6696, lng: 139.7679, dur: 90, open: '10:00', close: '21:00', fee: 1000 }),
  P({ id: 'tsukiji', name: 'Tsukiji Outer Market', area: 'Tsukiji', lat: 35.6654, lng: 139.7707, dur: 75, open: '06:00', close: '14:00', closedDays: [0, 3], closedNote: 'Many stalls shut Sun and Wed', morning: true, meal: 'lunch' }),
  P({ id: 'hamarikyu', name: 'Hamarikyu Gardens', area: 'Shiodome', lat: 35.6600, lng: 139.7633, dur: 60, open: '09:00', close: '17:00', fee: 300 }),
  P({ id: 'toyosu', name: 'Toyosu Market', area: 'Toyosu', lat: 35.6457, lng: 139.7849, dur: 75, open: '05:00', close: '15:00', closedDays: [0, 3], closedNote: 'Shut Sun and most Wed', morning: true }),
  P({ id: 'teamlab', name: 'teamLab Planets', area: 'Toyosu', lat: 35.6491, lng: 139.7898, dur: 120, open: '09:00', close: '22:00', fee: 3800 }),
  P({ id: 'odaiba', name: 'Odaiba Seaside Park', area: 'Odaiba', lat: 35.6298, lng: 139.7741, dur: 75, open: '00:00', close: '23:59' }),
  P({ id: 'tower', name: 'Tokyo Tower', area: 'Shiba', lat: 35.6586, lng: 139.7454, dur: 60, open: '09:00', close: '22:30', fee: 1200 }),
  P({ id: 'zojoji', name: 'Zojo-ji', area: 'Shiba', lat: 35.6575, lng: 139.7480, dur: 30, open: '09:00', close: '17:00' }),
  P({ id: 'mori', name: 'Mori Art Museum, Roppongi Hills', area: 'Roppongi', lat: 35.6605, lng: 139.7292, dur: 120, open: '10:00', close: '22:00', fee: 2000 }),
  P({ id: 'meiji', name: 'Meiji Jingu', area: 'Harajuku', lat: 35.6764, lng: 139.6993, dur: 60, open: '06:30', close: '16:30' }),
  P({ id: 'takeshita', name: 'Takeshita Street', area: 'Harajuku', lat: 35.6717, lng: 139.7026, dur: 45, open: '10:00', close: '20:00', meal: 'lunch' }),
  P({ id: 'omotesando', name: 'Omotesando', area: 'Harajuku', lat: 35.6654, lng: 139.7121, dur: 60, open: '11:00', close: '20:00' }),
  P({ id: 'yoyogi', name: 'Yoyogi Park', area: 'Harajuku', lat: 35.6717, lng: 139.6949, dur: 45, open: '00:00', close: '23:59' }),
  P({ id: 'shibuya', name: 'Shibuya Crossing', area: 'Shibuya', lat: 35.6595, lng: 139.7005, dur: 30, open: '00:00', close: '23:59' }),
  P({ id: 'shibuyasky', name: 'Shibuya Sky', area: 'Shibuya', lat: 35.6584, lng: 139.7022, dur: 60, open: '10:00', close: '22:30', fee: 2500 }),
  P({ id: 'nakameguro', name: 'Nakameguro canal', area: 'Nakameguro', lat: 35.6440, lng: 139.6990, dur: 60, open: '11:00', close: '21:00', meal: 'lunch' }),
  P({ id: 'shimokita', name: 'Shimokitazawa', area: 'Setagaya', lat: 35.6613, lng: 139.6680, dur: 90, open: '11:00', close: '20:00' }),
  P({ id: 'gyoen', name: 'Shinjuku Gyoen', area: 'Shinjuku', lat: 35.6852, lng: 139.7101, dur: 75, open: '09:00', close: '17:30', closedDays: [1], closedNote: 'Closed Mon', fee: 500 }),
  P({ id: 'tocho', name: 'Tokyo Metropolitan Government observatory', area: 'Shinjuku', lat: 35.6896, lng: 139.6917, dur: 45, open: '09:30', close: '22:00' }),
  P({ id: 'omoide', name: 'Omoide Yokocho', area: 'Shinjuku', lat: 35.6930, lng: 139.6996, dur: 60, open: '17:00', close: '23:30', meal: 'dinner' }),
  P({ id: 'goldengai', name: 'Golden Gai', area: 'Shinjuku', lat: 35.6938, lng: 139.7047, dur: 60, open: '19:00', close: '23:59', meal: 'dinner' }),
  P({ id: 'ikebukuro', name: 'Sunshine City, Ikebukuro', area: 'Ikebukuro', lat: 35.7289, lng: 139.7193, dur: 90, open: '10:00', close: '20:00' }),
  P({ id: 'ghibli', name: 'Ghibli Museum', area: 'Mitaka', lat: 35.6962, lng: 139.5704, dur: 120, open: '10:00', close: '18:00', closedDays: [2], closedNote: 'Closed Tue', fee: 1000 }),
  P({ id: 'inokashira', name: 'Inokashira Park', area: 'Kichijoji', lat: 35.6997, lng: 139.5733, dur: 60, open: '00:00', close: '23:59' }),
];

/** Places the first trip starts with: the Tokyo wishlist from the mockups. */
export const STARTER = ['tower', 'sensoji', 'meiji', 'tsukiji', 'akiba', 'shibuya', 'teamlab', 'tnm', 'gyoen', 'skytree', 'ginza', 'takeshita', 'omoide'];

/** Where you might stay; routes start and end here. */
export const BASES = [
  { name: 'Tokyo Station area', lat: 35.6812, lng: 139.7671 },
  { name: 'Shinjuku', lat: 35.6896, lng: 139.7006 },
  { name: 'Shibuya', lat: 35.6580, lng: 139.7016 },
  { name: 'Ginza', lat: 35.6717, lng: 139.7640 },
  { name: 'Asakusa', lat: 35.7119, lng: 139.7983 },
  { name: 'Ueno', lat: 35.7138, lng: 139.7773 },
  { name: 'Ikebukuro', lat: 35.7295, lng: 139.7109 },
];
