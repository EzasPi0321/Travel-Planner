// What the group shows people in words, and the links it hands out (ship test round 2: F2, F8, F10).
import { describe, expect, it } from 'vitest';
import { applyAll, envelope, startShared, type Member } from './changes';
import { activityLines, describe as describeChange } from './GroupSheet';
import { deviceLink, reachableLink, readJoinLink, refusedText, shareLink } from './useGroup';
import { seedTrip } from '../data/seed';
import { checkChange } from './schema';
import { CATALOGUE } from '../data/places';

const member = (id: string, name: string): Member => ({ id, name, color: '#000000', joinedAt: '2026-11-28T00:00:00Z' });

describe('group words and links', () => {
  it('G1 a move names the place and the day it went to, and a run of moves is one line', () => {
    const t = seedTrip();
    const p = CATALOGUE[0];
    const s0 = applyAll(startShared({ ...t, places: [...t.places, p], wishlist: [...t.wishlist, p.id] }), [envelope('ben', { kind: 'join', member: member('ben', 'Ben') })]);
    const day2 = Object.keys(s0.trip.days).sort()[1] ?? t.start;
    const mv = envelope('ben', { kind: 'move', id: p.id, to: day2, index: 0 });
    const s1 = applyAll(s0, [mv]);
    const n = Math.round((Date.parse(day2) - Date.parse(t.start)) / 86_400_000) + 1;
    expect(describeChange(mv, s1)).toBe(`Ben moved ${p.name} to Day ${n}`);
    const others = s1.trip.places.filter((x) => x.id !== p.id).slice(0, 3);
    // several places moved in the same instant is a re-plan (round 9: F16)
    const s2 = applyAll(s1, others.map((x) => envelope('ben', { kind: 'move', id: x.id, to: 'wish', index: 0 })));
    expect(activityLines(s2)[0].text).toBe('Ben re-planned the days');
    // moved by hand one after another, minutes apart, they stay "moved N places"
    const s3 = applyAll(s1, others.map((x, i) => ({ ...envelope('ben', { kind: 'move', id: x.id, to: 'wish', index: 0 }), at: new Date(Date.UTC(2026, 10, 30, 10, i * 5)).toISOString() })));
    expect(activityLines(s3)[0].text).toBe('Ben moved 4 places');
  });

  it('a repayment reads as one, and the server keeps its mark', () => {
    const s0 = applyAll(startShared(seedTrip()), [envelope('ana', { kind: 'join', member: member('ana', 'Ana') }), envelope('ben', { kind: 'join', member: member('ben', 'Ben') })]);
    const paid = envelope('ben', { kind: 'addExpense', expense: { id: 'x-1', what: 'Paid back Ben', amount: 50, currency: 'AUD', paidBy: 'guest-1', split: ['ben'], date: '2027-03-12', paid: true } });
    expect(describeChange(paid, s0)).toBe('Ben marked A$50.00 from Guest 1 to Ben as paid');
    expect(checkChange(paid.change)).toEqual(paid.change);
  });

  it('G2 a device link carries the member and secret after #, and reading it gives them back', () => {
    const s = { code: 'abcd1234', serverUrl: 'http://192.168.1.20:8787' };
    const plain = shareLink('http://192.168.1.20:5173/', s);
    expect(plain).not.toContain('#');
    const link = deviceLink('http://192.168.1.20:5173/', s, 'member-01', 's3cr~et/+');
    expect(new URL(link).search).not.toContain('s3cr');
    const back = readJoinLink(link)!;
    expect(back).toMatchObject({ code: 'abcd1234', serverUrl: s.serverUrl, memberId: 'member-01', token: 's3cr~et/+' });
    expect(readJoinLink(plain)!.token).toBeUndefined();
  });

  it('G4 a link made on this computer\'s own address points phones at the Wi-Fi address instead', () => {
    const s = { code: 'abcd1234', serverUrl: 'http://127.0.0.1:8787' };
    const lan = 'http://192.168.0.213:8787';
    const fromDesktop = reachableLink('http://127.0.0.1:4179/', s, lan);
    expect(fromDesktop).toBe(`${lan}/?join=abcd1234`);
    expect(new URL(deviceLink('http://localhost:5173/', s, 'member-01', 'k', lan)).origin).toBe(lan);
    // already on a Wi-Fi or public address: the link is left as it is
    expect(reachableLink('http://192.168.0.213:8787/', { ...s, serverUrl: lan }, lan)).toBe(`${lan}/?join=abcd1234`);
    expect(reachableLink('https://trip.example.com/', { ...s, serverUrl: 'https://trip.example.com' }, '')).toBe('https://trip.example.com/?join=abcd1234');
    // no Wi-Fi address known: nothing better to offer, and the sheet says so
    expect(reachableLink('http://127.0.0.1:4179/', s, '')).toContain('127.0.0.1:4179');
  });

  it('G6 with a public https address, every link uses it, wherever the app was opened', () => {
    const pub = 'https://quiet-river-trip.trycloudflare.com';
    const s = { code: 'abcd1234', serverUrl: 'http://192.168.0.213:8787' };
    expect(reachableLink('http://127.0.0.1:4179/', s, pub)).toBe(`${pub}/?join=abcd1234`);
    expect(reachableLink('http://192.168.0.213:8787/', s, pub)).toBe(`${pub}/?join=abcd1234`);
    expect(new URL(deviceLink('http://localhost:5173/', s, 'member-01', 'k', pub)).origin).toBe(pub);
  });

  it('G3 a refused change is named in the message, so it never vanishes without a word', () => {
    const p = { ...CATALOGUE[0], name: 'Tiny ramen place '.repeat(9) };
    const msg = refusedText([envelope('ben', { kind: 'addPlace', place: p })]);
    expect(msg).toContain('Tiny ramen place');
    expect(msg).toContain('could not be saved');
    expect(refusedText([envelope('ben', { kind: 'addTodo', todo: { id: 't', text: 'Buy Suica' } }), envelope('ben', { kind: 'addTodo', todo: { id: 'u', text: 'x' } })])).toContain('Buy Suica and 1 more');
  });
});
