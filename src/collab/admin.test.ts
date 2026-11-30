// Group admins: who they are, what only they can do, and what removing someone does.
import { describe, expect, it } from 'vitest';
import { activeMembers, adminsOf, applyAll, envelope, startShared, type Member, type SharedState } from './changes';
import { checkChange } from './schema';
import { seedTrip } from '../data/seed';

const m = (id: string): Member => ({ id, name: id[0].toUpperCase() + id.slice(1), color: '#000000', joinedAt: '' });
const email: Member = { id: 'email', name: 'Forwarded email', color: '#475569', joinedAt: '' };
/** a trip started by aki, the way the server starts one: the email member first, then the person who started it */
const trip = (): SharedState => applyAll(startShared(seedTrip()), [
  envelope('email', { kind: 'join', member: email }),
  ...['aki', 'ben', 'cai'].map((id) => envelope(id, { kind: 'join', member: m(id) })),
]);

describe('group admins', () => {
  it('AD1 the person who started the trip is its admin, and only admins can give or take admin rights', () => {
    const s = trip();
    expect(adminsOf(s)).toEqual(['aki']);
    // ben is not an admin: his attempt changes nothing
    const tried = applyAll(s, [envelope('ben', { kind: 'setAdmin', id: 'ben', on: true })]);
    expect(adminsOf(tried)).toEqual(['aki']);
    const made = applyAll(s, [envelope('aki', { kind: 'setAdmin', id: 'ben', on: true })]);
    expect(adminsOf(made)).toEqual(['aki', 'ben']);
    // now ben can take rights back, but a trip always keeps one admin
    const back = applyAll(made, [envelope('ben', { kind: 'setAdmin', id: 'aki', on: false })]);
    expect(adminsOf(back)).toEqual(['ben']);
    expect(adminsOf(applyAll(back, [envelope('ben', { kind: 'setAdmin', id: 'ben', on: false })]))).toEqual(['ben']);
    expect(checkChange({ kind: 'setAdmin', id: 'ben', on: true })).toBeTruthy();
  });

  it('AD2 a removed member can change nothing and cannot rejoin under that profile, but their costs still settle', () => {
    const cost = { id: 'x1', what: 'Taxi', amount: 3000, currency: 'JPY' as const, paidBy: 'cai', split: ['aki', 'cai'], date: '2026-12-07' };
    const s = applyAll(trip(), [envelope('cai', { kind: 'addExpense', expense: cost })]);
    // only an admin can remove, and not themselves
    expect(applyAll(s, [envelope('ben', { kind: 'removeMember', id: 'cai' })]).removed).toBeUndefined();
    expect(applyAll(s, [envelope('aki', { kind: 'removeMember', id: 'aki' })]).removed).toBeUndefined();
    const out = applyAll(s, [envelope('aki', { kind: 'removeMember', id: 'cai' })]);
    expect(out.removed).toEqual(['cai']);
    expect(activeMembers(out).map((x) => x.id)).toEqual(['aki', 'ben']);
    expect(out.members.some((x) => x.id === 'cai')).toBe(true);
    expect(out.expenses).toEqual([cost]);
    const v = out.version;
    const after = applyAll(out, [
      envelope('cai', { kind: 'addTodo', todo: { id: 't', text: 'sneaky' } }),
      envelope('cai', { kind: 'join', member: m('cai') }),
      envelope('cai', { kind: 'profile', member: m('cai') }),
    ]);
    expect(after.version).toBe(v);
    expect(after.todos).toEqual([]);
    // removing an admin also takes their rights
    const two = applyAll(s, [envelope('aki', { kind: 'setAdmin', id: 'ben', on: true }), envelope('aki', { kind: 'removeMember', id: 'ben' })]);
    expect(adminsOf(two)).toEqual(['aki']);
  });
});
