import type { LatLng } from '../types';

export interface Station extends LatLng {
  id: string;
  name: string;
}

export const STATIONS: Station[] = [
  // Tokyo core & Yamanote / Metro hubs
  { id: 'tokyo', name: 'Tokyo', lat: 35.6812, lng: 139.7671 },
  { id: 'kanda', name: 'Kanda', lat: 35.6917, lng: 139.7709 },
  { id: 'ochanomizu', name: 'Ochanomizu', lat: 35.6996, lng: 139.7652 },
  { id: 'iidabashi', name: 'Iidabashi', lat: 35.7021, lng: 139.7449 },
  { id: 'ichigaya', name: 'Ichigaya', lat: 35.6911, lng: 139.7356 },
  { id: 'yotsuya', name: 'Yotsuya', lat: 35.6860, lng: 139.7302 },
  { id: 'yurakucho', name: 'Yurakucho', lat: 35.6750, lng: 139.7634 },
  { id: 'otemachi', name: 'Otemachi', lat: 35.6848, lng: 139.7661 },
  { id: 'ginza', name: 'Ginza', lat: 35.6719, lng: 139.7650 },
  { id: 'tsukiji', name: 'Tsukiji', lat: 35.6675, lng: 139.7728 },
  { id: 'tsukishima', name: 'Tsukishima', lat: 35.6645, lng: 139.7848 },
  { id: 'shimbashi', name: 'Shimbashi', lat: 35.6664, lng: 139.7583 },
  { id: 'hamamatsucho', name: 'Hamamatsucho', lat: 35.6554, lng: 139.7571 },
  { id: 'kamiyacho', name: 'Kamiyacho', lat: 35.6630, lng: 139.7450 },
  { id: 'akabanebashi', name: 'Akabanebashi', lat: 35.6550, lng: 139.7438 },
  { id: 'toyosu', name: 'Toyosu', lat: 35.6550, lng: 139.7962 },
  { id: 'shinagawa', name: 'Shinagawa', lat: 35.6285, lng: 139.7388 },
  { id: 'roppongi', name: 'Roppongi', lat: 35.6628, lng: 139.7314 },
  { id: 'shibuya', name: 'Shibuya', lat: 35.6580, lng: 139.7016 },
  { id: 'harajuku', name: 'Harajuku', lat: 35.6702, lng: 139.7027 },
  { id: 'omotesando', name: 'Omotesando', lat: 35.6652, lng: 139.7125 },
  { id: 'shinjuku', name: 'Shinjuku', lat: 35.6896, lng: 139.7006 },
  { id: 'yoyogi', name: 'Yoyogi', lat: 35.6831, lng: 139.7020 },
  { id: 'ikebukuro', name: 'Ikebukuro', lat: 35.7295, lng: 139.7109 },
  { id: 'akihabara', name: 'Akihabara', lat: 35.6984, lng: 139.7731 },
  { id: 'ueno', name: 'Ueno', lat: 35.7141, lng: 139.7774 },
  { id: 'asakusa', name: 'Asakusa', lat: 35.7119, lng: 139.7984 },
  { id: 'oshiage', name: 'Oshiage', lat: 35.7101, lng: 139.8133 },
  { id: 'nihombashi', name: 'Nihombashi', lat: 35.6825, lng: 139.7736 },
  { id: 'monzen', name: 'Monzen-Nakacho', lat: 35.6720, lng: 139.7959 },
  { id: 'maihama', name: 'Maihama', lat: 35.6361, lng: 139.8837 },
  { id: 'mitaka', name: 'Mitaka', lat: 35.7027, lng: 139.5610 },
  { id: 'kichijoji', name: 'Kichijoji', lat: 35.7031, lng: 139.5797 },
  { id: 'nakano', name: 'Nakano', lat: 35.7057, lng: 139.6657 },

  // Kanto day trips & Shinkansen corridor
  { id: 'shin-yokohama', name: 'Shin-Yokohama', lat: 35.5074, lng: 139.6176 },
  { id: 'yokohama', name: 'Yokohama', lat: 35.4658, lng: 139.6223 },
  { id: 'kamakura', name: 'Kamakura', lat: 35.3190, lng: 139.5504 },
  { id: 'odawara', name: 'Odawara', lat: 35.2562, lng: 139.1556 },
  { id: 'hakone', name: 'Hakone-Yumoto', lat: 35.2332, lng: 139.1039 },
  { id: 'kawaguchiko', name: 'Kawaguchiko', lat: 35.4981, lng: 138.7688 },
  { id: 'nikko', name: 'Tobu-Nikko', lat: 36.7478, lng: 139.6203 },
  { id: 'utsunomiya', name: 'Utsunomiya', lat: 36.5591, lng: 139.8984 },
  { id: 'takasaki', name: 'Takasaki', lat: 36.3228, lng: 139.0127 },
  { id: 'karuizawa', name: 'Karuizawa', lat: 36.3428, lng: 138.6350 },
  { id: 'naganohara', name: 'Naganohara-Kusatsuguchi', lat: 36.5517, lng: 138.6378 },
  { id: 'mishima', name: 'Mishima', lat: 35.1263, lng: 138.9110 },
  { id: 'shizuoka', name: 'Shizuoka', lat: 34.9719, lng: 138.3889 },
  { id: 'hamamatsu', name: 'Hamamatsu', lat: 34.7038, lng: 137.7350 },

  // Tokaido / Hokuriku / Sanyo Shinkansen & Kansai
  { id: 'nagoya', name: 'Nagoya', lat: 35.1709, lng: 136.8815 },
  { id: 'kyoto', name: 'Kyoto', lat: 34.9858, lng: 135.7588 },
  { id: 'kawaramachi', name: 'Kawaramachi', lat: 35.0037, lng: 135.7689 },
  { id: 'inari', name: 'Fushimi-Inari', lat: 34.9671, lng: 135.7727 },
  { id: 'arashiyama', name: 'Arashiyama', lat: 35.0148, lng: 135.6776 },
  { id: 'shin-osaka', name: 'Shin-Osaka', lat: 34.7335, lng: 135.5003 },
  { id: 'osaka', name: 'Osaka', lat: 34.7025, lng: 135.4959 },
  { id: 'namba', name: 'Namba', lat: 34.6660, lng: 135.5005 },
  { id: 'morinomiya', name: 'Morinomiya', lat: 34.6806, lng: 135.5330 },
  { id: 'tennoji', name: 'Tennoji', lat: 34.6466, lng: 135.5133 },
  { id: 'nara', name: 'Nara', lat: 34.6808, lng: 135.8194 },
  { id: 'hiroshima', name: 'Hiroshima', lat: 34.3977, lng: 132.4757 },
  { id: 'miyajima', name: 'Miyajimaguchi', lat: 34.3125, lng: 132.3033 },
  { id: 'kanazawa', name: 'Kanazawa', lat: 36.5781, lng: 136.6478 },
  { id: 'takayama', name: 'Takayama', lat: 36.1408, lng: 137.2513 },
  { id: 'sapporo', name: 'Sapporo', lat: 43.0686, lng: 141.3508 },
  { id: 'fukuoka', name: 'Hakata', lat: 33.5897, lng: 130.4207 },
];

const EDGES: [string, string][] = [
  // Yamanote & inner Tokyo rail
  ['tokyo', 'akihabara'], ['akihabara', 'ueno'], ['ueno', 'ikebukuro'], ['ikebukuro', 'shinjuku'],
  ['shinjuku', 'yoyogi'], ['yoyogi', 'harajuku'], ['harajuku', 'shibuya'], ['shibuya', 'shinagawa'],
  ['shinagawa', 'hamamatsucho'], ['hamamatsucho', 'shimbashi'], ['shimbashi', 'tokyo'],
  // Metro cross-lines
  ['tokyo', 'otemachi'], ['otemachi', 'nihombashi'], ['nihombashi', 'monzen'], ['monzen', 'toyosu'],
  ['tokyo', 'ginza'], ['ginza', 'tsukiji'], ['tsukiji', 'tsukishima'], ['tsukishima', 'toyosu'],
  ['yurakucho', 'ginza'], ['tokyo', 'yurakucho'], ['yurakucho', 'shimbashi'], ['ginza', 'shimbashi'],
  ['shimbashi', 'akabanebashi'], ['shimbashi', 'kamiyacho'], ['kamiyacho', 'roppongi'], ['akabanebashi', 'roppongi'], ['roppongi', 'shibuya'],
  ['shibuya', 'omotesando'], ['omotesando', 'ginza'],
  ['tokyo', 'kanda'], ['kanda', 'ochanomizu'], ['ochanomizu', 'iidabashi'], ['iidabashi', 'ichigaya'], ['ichigaya', 'yotsuya'], ['yotsuya', 'shinjuku'],
  ['kanda', 'akihabara'],
  ['ueno', 'asakusa'], ['asakusa', 'oshiage'], ['akihabara', 'asakusa'],
  ['tokyo', 'maihama'], ['toyosu', 'maihama'],
  // Chuo line west
  ['shinjuku', 'nakano'], ['nakano', 'kichijoji'], ['kichijoji', 'mitaka'],
  // Kanto regional & Shinkansen
  ['tokyo', 'shinagawa'], ['shinagawa', 'shin-yokohama'], ['shinagawa', 'yokohama'],
  ['yokohama', 'kamakura'], ['shin-yokohama', 'odawara'], ['odawara', 'hakone'],
  ['shinjuku', 'kawaguchiko'], ['mishima', 'kawaguchiko'], ['ueno', 'utsunomiya'],
  ['ueno', 'takasaki'], ['takasaki', 'naganohara'], ['takasaki', 'karuizawa'], ['utsunomiya', 'nikko'], ['asakusa', 'nikko'],
  // Tokaido / Sanyo / Hokuriku Shinkansen & Kansai
  ['odawara', 'mishima'], ['mishima', 'shizuoka'], ['shizuoka', 'hamamatsu'], ['hamamatsu', 'nagoya'], ['nagoya', 'kyoto'], ['nagoya', 'takayama'], ['takayama', 'kanazawa'],
  ['tokyo', 'kanazawa'], ['kyoto', 'kawaramachi'], ['kyoto', 'inari'], ['kyoto', 'arashiyama'],
  ['kyoto', 'shin-osaka'], ['kyoto', 'nara'], ['shin-osaka', 'osaka'], ['osaka', 'namba'],
  ['namba', 'nara'], ['osaka', 'morinomiya'], ['morinomiya', 'tennoji'], ['tennoji', 'namba'], ['shin-osaka', 'hiroshima'], ['hiroshima', 'miyajima'], ['hiroshima', 'fukuoka'],
  ['tokyo', 'sapporo'],
];

const BY_ID = new Map(STATIONS.map((s) => [s.id, s]));
const ADJ = new Map<string, string[]>();
for (const [a, b] of EDGES) {
  if (!ADJ.has(a)) ADJ.set(a, []);
  if (!ADJ.has(b)) ADJ.set(b, []);
  ADJ.get(a)!.push(b);
  ADJ.get(b)!.push(a);
}

function sqDist(a: LatLng, b: LatLng) {
  const dx = (a.lng - b.lng) * Math.cos(((a.lat + b.lat) * Math.PI) / 360);
  const dy = a.lat - b.lat;
  return dx * dx + dy * dy;
}

function nearestStation(p: LatLng, maxDeg = 0.25): Station | null {
  let best: Station | null = null;
  let bestD = maxDeg * maxDeg;
  for (const s of STATIONS) {
    const d = sqDist(p, s);
    if (d < bestD) { bestD = d; best = s; }
  }
  return best;
}

/** Finds a shortest station-to-station rail path between two coordinates if both snap to the network. */
export function findRailPath(from: LatLng, to: LatLng): { stations: Station[]; railPoints: LatLng[] } | null {
  const s0 = nearestStation(from);
  const s1 = nearestStation(to);
  if (!s0 || !s1) return null;
  if (s0.id === s1.id) return { stations: [s0], railPoints: [s0] };

  const dist = new Map<string, number>([[s0.id, 0]]);
  const prev = new Map<string, string>();
  const queue = new Set<string>([s0.id]);

  while (queue.size) {
    let cur = '';
    let best = Infinity;
    for (const id of queue) {
      const d = dist.get(id) ?? Infinity;
      if (d < best) { best = d; cur = id; }
    }
    if (!cur || cur === s1.id) break;
    queue.delete(cur);
    const curS = BY_ID.get(cur)!;
    for (const nxt of ADJ.get(cur) ?? []) {
      const nxtS = BY_ID.get(nxt)!;
      const alt = best + Math.sqrt(sqDist(curS, nxtS));
      if (alt < (dist.get(nxt) ?? Infinity)) {
        dist.set(nxt, alt);
        prev.set(nxt, cur);
        queue.add(nxt);
      }
    }
  }

  if (!prev.has(s1.id)) return null;
  const chain: Station[] = [];
  let at: string | undefined = s1.id;
  while (at) {
    chain.push(BY_ID.get(at)!);
    at = prev.get(at);
  }
  chain.reverse();
  return { stations: chain, railPoints: chain.map((s) => ({ lat: s.lat, lng: s.lng })) };
}
