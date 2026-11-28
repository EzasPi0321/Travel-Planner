import type { Place } from '../types';

// Approximate coordinates, typical opening hours, closed weekdays (0 = Sunday) and adult fees in yen.
// Hours change with seasons and holidays: the app says to check before going.
type Seed = Omit<Place, 'dur'> & { dur?: number };
const P = (p: Seed): Place => ({ dur: 60, city: 'Tokyo', ...p });

export const CATALOGUE: Place[] = [
  // ---- Tokyo ----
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

  // ---- Kyoto ----
  P({ id: 'fushimi', name: 'Fushimi Inari Taisha', city: 'Kyoto', area: 'Fushimi', lat: 34.9671, lng: 135.7727, dur: 90, open: '00:00', close: '23:59', morning: true }),
  P({ id: 'kiyomizu', name: 'Kiyomizu-dera', city: 'Kyoto', area: 'Higashiyama', lat: 34.9949, lng: 135.7850, dur: 75, open: '06:00', close: '18:00', fee: 500 }),
  P({ id: 'gion', name: 'Gion & Hanamikoji', city: 'Kyoto', area: 'Gion', lat: 35.0037, lng: 135.7756, dur: 60, open: '00:00', close: '23:59', meal: 'dinner' }),
  P({ id: 'nishiki', name: 'Nishiki Market', city: 'Kyoto', area: 'Nakagyo', lat: 35.0050, lng: 135.7649, dur: 60, open: '09:30', close: '18:00', meal: 'lunch' }),
  P({ id: 'arashiyama', name: 'Arashiyama Bamboo Grove', city: 'Kyoto', area: 'Arashiyama', lat: 35.0168, lng: 135.6713, dur: 75, open: '00:00', close: '23:59', morning: true }),
  P({ id: 'kinkakuji', name: 'Kinkaku-ji (Golden Pavilion)', city: 'Kyoto', area: 'Kita', lat: 35.0394, lng: 135.7292, dur: 60, open: '09:00', close: '17:00', fee: 500 }),
  P({ id: 'nijo', name: 'Nijo Castle', city: 'Kyoto', area: 'Nakagyo', lat: 35.0142, lng: 135.7482, dur: 75, open: '08:45', close: '17:00', fee: 800 }),
  P({ id: 'philosopher', name: "Philosopher's Path", city: 'Kyoto', area: 'Sakyo', lat: 35.0268, lng: 135.7955, dur: 60, open: '00:00', close: '23:59' }),

  // ---- Osaka ----
  P({ id: 'dotonbori', name: 'Dotonbori', city: 'Osaka', area: 'Namba', lat: 34.6687, lng: 135.5013, dur: 90, open: '11:00', close: '23:59', meal: 'dinner' }),
  P({ id: 'osakacastle', name: 'Osaka Castle', city: 'Osaka', area: 'Chuo', lat: 34.6873, lng: 135.5262, dur: 90, open: '09:00', close: '17:00', fee: 600 }),
  P({ id: 'kuromon', name: 'Kuromon Ichiba Market', city: 'Osaka', area: 'Nipponbashi', lat: 34.6654, lng: 135.5063, dur: 60, open: '09:00', close: '17:00', meal: 'lunch' }),
  P({ id: 'shinsekai', name: 'Shinsekai & Tsutenkaku', city: 'Osaka', area: 'Naniwa', lat: 34.6525, lng: 135.5063, dur: 75, open: '10:00', close: '22:00', meal: 'dinner' }),
  P({ id: 'umedasky', name: 'Umeda Sky Building', city: 'Osaka', area: 'Umeda', lat: 34.7055, lng: 135.4897, dur: 60, open: '09:30', close: '22:30', fee: 2000 }),
  P({ id: 'usj', name: 'Universal Studios Japan', city: 'Osaka', area: 'Konohana', lat: 34.6654, lng: 135.4323, dur: 360, open: '09:00', close: '21:00', fee: 8600 }),

  // ---- Nara ----
  P({ id: 'narapark', name: 'Nara Park & Todai-ji', city: 'Nara', area: 'Nara', lat: 34.6890, lng: 135.8398, dur: 120, open: '07:30', close: '17:30', fee: 800 }),
  P({ id: 'kasuga', name: 'Kasuga Taisha', city: 'Nara', area: 'Nara', lat: 34.6814, lng: 135.8484, dur: 60, open: '06:30', close: '17:30' }),

  // ---- Hakone, Mt Fuji, Kamakura & Nikko ----
  P({ id: 'hakoneopenair', name: 'Hakone Open-Air Museum', city: 'Hakone', area: 'Gora', lat: 35.2449, lng: 139.0513, dur: 90, open: '09:00', close: '17:00', fee: 2000 }),
  P({ id: 'hakoneshrine', name: 'Hakone Shrine & Lake Ashi', city: 'Hakone', area: 'Moto-Hakone', lat: 35.2046, lng: 139.0252, dur: 75, open: '08:15', close: '17:00' }),
  P({ id: 'chureito', name: 'Chureito Pagoda (Mt Fuji view)', city: 'Fujiyoshida', area: 'Arakura', lat: 35.5013, lng: 138.8014, dur: 75, open: '00:00', close: '23:59', morning: true }),
  P({ id: 'kamakura', name: 'Great Buddha of Kamakura', city: 'Kamakura', area: 'Hase', lat: 35.3167, lng: 139.5362, dur: 60, open: '08:00', close: '17:30', fee: 300 }),
  P({ id: 'enoshima', name: 'Enoshima Island', city: 'Kamakura', area: 'Enoshima', lat: 35.2997, lng: 139.4801, dur: 120, open: '09:00', close: '20:00', meal: 'lunch' }),
  P({ id: 'nikko', name: 'Nikko Toshogu Shrine', city: 'Nikko', area: 'Nikko', lat: 36.7581, lng: 139.5988, dur: 120, open: '09:00', close: '17:00', fee: 1600 }),

  // ---- Hiroshima & Miyajima ----
  P({ id: 'hiroshimapeace', name: 'Hiroshima Peace Memorial Park', city: 'Hiroshima', area: 'Naka', lat: 34.3929, lng: 132.4525, dur: 120, open: '07:30', close: '19:00', fee: 200 }),
  P({ id: 'miyajima', name: 'Itsukushima Shrine (Miyajima)', city: 'Hiroshima', area: 'Miyajima', lat: 34.2961, lng: 132.3198, dur: 150, open: '06:30', close: '18:00', fee: 300 }),

  // ---- Kanazawa & Takayama ----
  P({ id: 'kenrokuen', name: 'Kenroku-en Garden', city: 'Kanazawa', area: 'Kanazawa', lat: 36.5621, lng: 136.6626, dur: 75, open: '07:00', close: '18:00', fee: 320 }),
  P({ id: 'higashichaya', name: 'Higashi Chaya District', city: 'Kanazawa', area: 'Kanazawa', lat: 36.5724, lng: 136.6669, dur: 60, open: '09:00', close: '18:00' }),
  P({ id: 'shirakawago', name: 'Shirakawa-go Village', city: 'Takayama', area: 'Shirakawa', lat: 36.2578, lng: 136.9062, dur: 150, open: '09:00', close: '17:00' }),

  // ---- Sapporo & Fukuoka ----
  P({ id: 'odoripark', name: 'Odori Park & Sapporo TV Tower', city: 'Sapporo', area: 'Chuo', lat: 43.0604, lng: 141.3536, dur: 60, open: '09:00', close: '22:00' }),
  P({ id: 'sapporonijo', name: 'Sapporo Nijo Fish Market', city: 'Sapporo', area: 'Chuo', lat: 43.0581, lng: 141.3588, dur: 60, open: '07:00', close: '18:00', morning: true, meal: 'lunch' }),
  P({ id: 'dazaifu', name: 'Dazaifu Tenmangu', city: 'Fukuoka', area: 'Dazaifu', lat: 33.5214, lng: 130.5349, dur: 75, open: '06:30', close: '19:00' }),
  P({ id: 'nakasu', name: 'Nakasu Yatai Food Stalls', city: 'Fukuoka', area: 'Hakata', lat: 33.5919, lng: 130.4055, dur: 75, open: '18:00', close: '23:59', meal: 'dinner' }),
];

/** Places the first trip starts with: the Tokyo wishlist from the mockups. */
export const STARTER = ['tower', 'sensoji', 'meiji', 'tsukiji', 'akiba', 'shibuya', 'teamlab', 'tnm', 'gyoen', 'skytree', 'ginza', 'takeshita', 'omoide'];

/** Where you might stay across Japan; routes start and end here. */
export const BASES = [
  { name: 'Tokyo Station area', city: 'Tokyo', lat: 35.6812, lng: 139.7671 },
  { name: 'Shinjuku', city: 'Tokyo', lat: 35.6896, lng: 139.7006 },
  { name: 'Shibuya', city: 'Tokyo', lat: 35.6580, lng: 139.7016 },
  { name: 'Ginza', city: 'Tokyo', lat: 35.6717, lng: 139.7640 },
  { name: 'Asakusa', city: 'Tokyo', lat: 35.7119, lng: 139.7983 },
  { name: 'Ueno', city: 'Tokyo', lat: 35.7138, lng: 139.7773 },
  { name: 'Ikebukuro', city: 'Tokyo', lat: 35.7295, lng: 139.7109 },
  { name: 'Kyoto Station area', city: 'Kyoto', lat: 34.9858, lng: 135.7588 },
  { name: 'Gion / Kawaramachi', city: 'Kyoto', lat: 35.0037, lng: 135.7710 },
  { name: 'Osaka Namba', city: 'Osaka', lat: 34.6660, lng: 135.5013 },
  { name: 'Osaka Umeda', city: 'Osaka', lat: 34.7025, lng: 135.4959 },
  { name: 'Hakone-Yumoto', city: 'Hakone', lat: 35.2333, lng: 139.1039 },
  { name: 'Hiroshima Station', city: 'Hiroshima', lat: 34.3977, lng: 132.4754 },
  { name: 'Kanazawa Station', city: 'Kanazawa', lat: 36.5781, lng: 136.6481 },
  { name: 'Sapporo Station', city: 'Sapporo', lat: 43.0687, lng: 141.3508 },
  { name: 'Hakata (Fukuoka)', city: 'Fukuoka', lat: 33.5902, lng: 130.4207 },
];
