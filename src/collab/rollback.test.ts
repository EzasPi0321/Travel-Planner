// The trip server lost saved changes (10 Dec 2026: answered version 1166, came back at 1144). These check that a phone
// notices, sends its own lost changes again, and stops showing a copy nobody else can see.
import { describe, expect, it } from 'vitest';
import { applyAll, envelope, startShared, type Envelope, type Member, type SharedState } from './changes';
import { reconcile } from './rollback';
import { seedTrip } from '../data/seed';

const m = (id: string): Member => ({ id, name: id, color: '#000000', joinedAt: '2026-12-01T00:00:00Z' });
const base = applyAll(startShared(seedTrip()), [envelope('me-aaaaaa', { kind: 'join', member: m('me-aaaaaa') }), envelope('fr-bbbbbb', { kind: 'join', member: m('fr-bbbbbb') })]);
const label = (who: string, text: string): Envelope => envelope(who, { kind: 'dayLabel', date: base.trip.start, label: text });

describe('a phone and a server that lost changes', () => {
  it('R1 a newer server copy is simply taken', () => {
    const later = applyAll(base, [label('fr-bbbbbb', 'Tokyo')]);
    expect(reconcile(base, later, 'me-aaaaaa')).toEqual({ state: later, resend: [], wentBack: false });
    expect(reconcile(null, base, 'me-aaaaaa').state).toBe(base);
  });

  it('R2 a late answer (older, nothing new) keeps the newer copy and only re-sends my own missing changes', () => {
    const mine = label('me-aaaaaa', 'Ueno');
    const theirs = label('fr-bbbbbb', 'Asakusa');
    const ours = applyAll(base, [theirs, mine]);
    const r = reconcile(ours, base, 'me-aaaaaa');
    expect(r.state).toBe(ours);
    expect(r.wentBack).toBe(false);
    // re-sending is harmless: the server skips a change it already has
    expect(r.resend.map((e) => e.id)).toEqual([mine.id]);
    expect(applyAll(ours, r.resend).version).toBe(ours.version);
  });

  it('R3 the server went back and a friend edited the older trip: take the server copy and re-send my lost changes', () => {
    const mine = [label('me-aaaaaa', 'Kyoto'), label('me-aaaaaa', 'Kyoto day')];
    const lostFriend = label('fr-bbbbbb', 'lost');
    const ours = applyAll(base, [...mine, lostFriend]); // what every phone saw before the restart
    const server = applyAll(base, [label('fr-bbbbbb', 'after restart')]); // back to base, then a new edit
    const r = reconcile(ours, server, 'me-aaaaaa');
    expect(r.wentBack).toBe(true);
    expect(r.state).toBe(server);
    expect(r.resend.map((e) => e.id)).toEqual(mine.map((e) => e.id)); // only mine: a friend's phone re-sends theirs
    const healed: SharedState = applyAll(server, r.resend);
    expect(healed.version).toBeGreaterThan(server.version);
    expect(mine.every((e) => healed.applied.includes(e.id))).toBe(true);
  });

  it('R4 the server went back and others passed my version: still noticed, by the changes it lacks', () => {
    const mine = label('me-aaaaaa', 'Nara');
    const ours = applyAll(base, [mine]);
    const server = applyAll(base, [label('fr-bbbbbb', 'a'), label('fr-bbbbbb', 'b'), label('fr-bbbbbb', 'c')]);
    expect(server.version).toBeGreaterThan(ours.version);
    const r = reconcile(ours, server, 'me-aaaaaa');
    expect(r.state).toBe(server);
    expect(r.resend.map((e) => e.id)).toEqual([mine.id]);
  });

  it('R5 never re-sends a join, nor anything without knowing who I am', () => {
    const ours = applyAll(base, [label('me-aaaaaa', 'x')]);
    const server = startShared(seedTrip());
    expect(reconcile(ours, server, 'me-aaaaaa').resend.every((e) => e.change.kind !== 'join')).toBe(true);
    expect(reconcile(ours, server, undefined).resend).toEqual([]);
  });
});
