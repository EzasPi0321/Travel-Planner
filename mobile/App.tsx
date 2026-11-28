import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert, Linking, Modal, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';

import type { Booking, ISODate, LatLng, Place, Trip } from '../src/types';
import { seedTrip } from '../src/data/seed';
import { CATALOGUE } from '../src/data/places';
import { fmtDay, hm, isISO, toHM, tripDays } from '../src/dates';
import { autoPlan, applyPlan } from '../src/plan/autoplan';
import { addBookings, addPlace, movePlace, removeBooking, removePlace, setDates, simulateTrip, summarize, updatePlace } from '../src/plan/trip';
import { dayEndpoints } from '../src/plan/schedule';
import { mapsLink } from '../src/plan/geo';
import { parseEmail } from '../src/import/parse';
import { toBooking, localEvents, newId } from '../src/import/toBookings';
import { searchJapanPlaces, type PlaceHit } from '../src/search/placesSearch';
import { localHotelSuggestions } from '../src/import/hotelSearch';
import { balances, DEFAULT_RATES, fmtYen, settle, toYen, type Currency, type Wallet } from '../src/features/expenses/money';

const TRIP_KEY = 'travel-planner.mobile.trip.v1';
const WALLET_KEY = 'travel-planner.mobile.wallet.v1';
const GKEY = 'travel-planner.mobile.google-key';
const SYNC_KEY = 'travel-planner.mobile.sync.v1';

const DAY_COLORS = ['#2F5D8A', '#B3261E', '#3B7D4F', '#8A5A9E', '#B5651D', '#1F7A7A', '#6B4E2E'];
const dayColor = (i: number) => DAY_COLORS[i % DAY_COLORS.length];

interface SyncInfo { serverUrl: string; tripId: string; inboundEmail: string }

export default function App() {
  const [trip, setTrip] = useState<Trip>(seedTrip);
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<'plan' | 'bookings' | 'money'>('plan');
  const [googleKey, setGoogleKey] = useState(process.env.EXPO_PUBLIC_GOOGLE_PLACES_KEY ?? '');
  const [sync, setSync] = useState<SyncInfo | null>(null);
  const [sheet, setSheet] = useState<'none' | 'add' | 'import' | 'settings'>('none');
  const [editing, setEditing] = useState<Place | null>(null);
  const [picking, setPicking] = useState(false);
  const [pickedPos, setPickedPos] = useState<LatLng | null>(null);
  const [toast, setToast] = useState('');

  // Add/Edit place state
  const [searchQ, setSearchQ] = useState('');
  const [cityFilter, setCityFilter] = useState('All');
  const [liveHits, setLiveHits] = useState<PlaceHit[]>([]);
  const [placeName, setPlaceName] = useState('');
  const [placeLat, setPlaceLat] = useState('');
  const [placeLng, setPlaceLng] = useState('');
  const [placeDur, setPlaceDur] = useState('60');

  // Import state
  const [emailText, setEmailText] = useState('');

  // Sync state
  const [serverUrl, setServerUrl] = useState('http://localhost:8787');
  const [joinCode, setJoinCode] = useState('');

  // Wallet state
  const [wallet, setWallet] = useState<Wallet>(() => ({
    people: ['Traveller 1', 'Traveller 2'],
    rates: { ...DEFAULT_RATES },
    expenses: [],
  }));
  const [expWhat, setExpWhat] = useState('');
  const [expAmt, setExpAmt] = useState('');
  const [expCurr, setExpCurr] = useState<Currency>('JPY');
  const [expPaidBy, setExpPaidBy] = useState(0);

  useEffect(() => {
    Promise.all([
      AsyncStorage.getItem(TRIP_KEY),
      AsyncStorage.getItem(WALLET_KEY),
      AsyncStorage.getItem(GKEY),
      AsyncStorage.getItem(SYNC_KEY),
    ]).then(([tRaw, wRaw, gRaw, sRaw]) => {
      if (tRaw) {
        try {
          const parsed = JSON.parse(tRaw) as Trip;
          if (parsed?.version === 1) setTrip(parsed);
        } catch { /* keep seed */ }
      }
      if (wRaw) {
        try { setWallet(JSON.parse(wRaw) as Wallet); } catch { /* keep default */ }
      }
      if (gRaw) setGoogleKey(gRaw);
      if (sRaw) {
        try {
          const sc = JSON.parse(sRaw) as SyncInfo;
          setSync(sc);
          setServerUrl(sc.serverUrl);
        } catch { /* ignore */ }
      }
      setLoaded(true);
    });
  }, []);

  useEffect(() => {
    if (loaded) AsyncStorage.setItem(TRIP_KEY, JSON.stringify(trip)).catch(() => {});
  }, [trip, loaded]);

  useEffect(() => {
    if (loaded) AsyncStorage.setItem(WALLET_KEY, JSON.stringify(wallet)).catch(() => {});
  }, [wallet, loaded]);

  useEffect(() => {
    setWallet((w) => ({
      ...w,
      people: Array.from({ length: trip.travellers }, (_, i) => w.people[i] || `Traveller ${i + 1}`),
    }));
  }, [trip.travellers]);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2600);
  }, []);

  const days = useMemo(() => tripDays(trip.start, trip.end), [trip.start, trip.end]);
  const sims = useMemo(() => simulateTrip(trip), [trip]);
  const summary = useMemo(() => (trip.planned ? summarize(trip) : null), [trip]);
  const byId = useMemo(() => new Map(trip.places.map((p) => [p.id, p])), [trip.places]);
  const outsideBookings = useMemo(
    () => trip.bookings.flatMap((b) => localEvents(b).filter((e) => !days.includes(e.date)).map((e) => ({ b, e }))),
    [trip.bookings, days],
  );

  const runPlan = (weight: 0 | 1 | 2 = trip.weight) => {
    const r = autoPlan(trip, weight);
    const next: Trip = { ...applyPlan(trip, r, weight), unplacedWhy: Object.fromEntries(r.unplaced.map((u) => [u.id, u.why])) };
    setTrip(next);
    const used = Object.values(r.days).filter((d) => d.length).length;
    flash(r.unplaced.length ? `Planned ${used} days · ${r.unplaced.length} did not fit` : `Planned ${used} days · every rule kept`);
  };

  const openPlaceEditor = (p?: Place) => {
    setEditing(p ?? null);
    setPlaceName(p?.name ?? '');
    setPlaceLat(p ? String(p.lat) : pickedPos ? String(pickedPos.lat) : '');
    setPlaceLng(p ? String(p.lng) : pickedPos ? String(pickedPos.lng) : '');
    setPlaceDur(String(p?.dur ?? 60));
    setLiveHits([]);
    setSheet('add');
  };

  const handleSaveCustomPlace = () => {
    const lat = parseFloat(placeLat);
    const lng = parseFloat(placeLng);
    if (!placeName.trim() || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      Alert.alert('Missing info', 'Enter a name and valid latitude/longitude (or pick on map).');
      return;
    }
    const dur = Math.min(600, Math.max(10, parseInt(placeDur, 10) || 60));
    if (editing) {
      setTrip((t) => updatePlace(t, { ...editing, name: placeName.trim(), lat, lng, dur }));
      flash(`${placeName.trim()} updated`);
    } else {
      const p: Place = { id: newId('p'), name: placeName.trim(), lat, lng, dur, custom: true };
      setTrip((t) => addPlace(t, p));
      flash(`${p.name} added to wishlist`);
    }
    setSheet('none');
    setEditing(null);
    setPickedPos(null);
  };

  const runPlaceSearch = async () => {
    if (!searchQ.trim()) return;
    try {
      const hits = await searchJapanPlaces(searchQ, googleKey || undefined);
      setLiveHits(hits);
    } catch (e) {
      Alert.alert('Search error', (e as Error).message);
    }
  };

  const handleImportEmail = () => {
    const parsed = parseEmail(emailText);
    if (!parsed.bookings.length) {
      Alert.alert('No booking found', parsed.notes.join('\n') || 'Paste a flight or hotel confirmation email.');
      return;
    }
    const bs = parsed.bookings.map((b) => toBooking(b));
    const r = addBookings(trip, bs);
    setTrip(r.trip);
    setEmailText('');
    setSheet('none');
    flash(`Added ${bs.length - r.skipped} booking(s)`);
  };

  const handleConnectSync = async () => {
    try {
      const url = serverUrl.trim().replace(/\/+$/, '');
      const res = await fetch(`${url}/api/trips`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trip }),
      });
      if (!res.ok) throw new Error(`Server error ${res.status}`);
      const data = (await res.json()) as { id: string; inboundEmail: string };
      const sc = { serverUrl: url, tripId: data.id, inboundEmail: data.inboundEmail };
      setSync(sc);
      await AsyncStorage.setItem(SYNC_KEY, JSON.stringify(sc));
      flash(`Sync connected: ${data.id}`);
    } catch (e) {
      Alert.alert('Sync failed', (e as Error).message);
    }
  };

  const handleJoinOrPull = async (idOverride?: string) => {
    try {
      const url = (sync?.serverUrl ?? serverUrl).trim().replace(/\/+$/, '');
      const id = (idOverride ?? sync?.tripId ?? joinCode).trim().toLowerCase();
      if (!id) return;
      const res = await fetch(`${url}/api/trips/${encodeURIComponent(id)}`);
      if (!res.ok) throw new Error(`Sync error ${res.status}`);
      const data = (await res.json()) as { id: string; inboundEmail: string; trip: Trip };
      const sc = { serverUrl: url, tripId: data.id, inboundEmail: data.inboundEmail };
      setSync(sc);
      setTrip(data.trip);
      await AsyncStorage.setItem(SYNC_KEY, JSON.stringify(sc));
      flash(`Synced (${data.trip.bookings.length} bookings)`);
    } catch (e) {
      Alert.alert('Sync failed', (e as Error).message);
    }
  };

  const movePrompt = (id: string, name: string) => {
    const opts = [
      ...days.map((d, i) => ({ text: `Day ${i + 1} · ${fmtDay(d)}`, onPress: () => setTrip((t) => movePlace(t, id, d)) })),
      { text: 'Wishlist', onPress: () => setTrip((t) => movePlace(t, id, 'wish')) },
      { text: 'Edit details', onPress: () => { const p = byId.get(id); if (p) openPlaceEditor(p); } },
      { text: 'Remove', style: 'destructive' as const, onPress: () => setTrip((t) => removePlace(t, id)) },
      { text: 'Cancel', style: 'cancel' as const },
    ];
    Alert.alert(name, 'Move or edit stop', opts);
  };

  const bal = useMemo(() => balances(wallet), [wallet]);
  const transfers = useMemo(() => settle(bal), [bal]);

  const initialRegion = {
    latitude: trip.base.lat,
    longitude: trip.base.lng,
    latitudeDelta: 0.14,
    longitudeDelta: 0.14,
  };

  return (
    <SafeAreaView style={st.root}>
      <StatusBar style="dark" />
      {/* Native Google Map */}
      <View style={st.mapBox}>
        <MapView
          provider={PROVIDER_GOOGLE}
          style={StyleSheet.absoluteFill}
          initialRegion={initialRegion}
          onPress={(e) => {
            if (!picking) return;
            const c = e.nativeEvent.coordinate;
            setPicking(false);
            setPickedPos({ lat: +c.latitude.toFixed(5), lng: +c.longitude.toFixed(5) });
            setPlaceLat(String(+c.latitude.toFixed(5)));
            setPlaceLng(String(+c.longitude.toFixed(5)));
            setSheet('add');
          }}
        >
          <Marker coordinate={{ latitude: trip.base.lat, longitude: trip.base.lng }} title={`Base: ${trip.base.name}`} pinColor="#1F2A44" />
          {sims.map((s, i) => {
            const c = dayColor(i);
            const ep = dayEndpoints(trip, s.date);
            const coords = s.rows.length
              ? [{ latitude: ep.start.lat, longitude: ep.start.lng }, ...s.rows.map((r) => ({ latitude: r.place.lat, longitude: r.place.lng })), { latitude: ep.end.lat, longitude: ep.end.lng }]
              : [];
            return (
              <React.Fragment key={s.date}>
                {coords.length > 1 && <Polyline coordinates={coords} strokeColor={c} strokeWidth={3} />}
                {s.rows.map((r, j) => (
                  <Marker
                    key={r.place.id}
                    coordinate={{ latitude: r.place.lat, longitude: r.place.lng }}
                    title={`${j + 1}. ${r.place.name}`}
                    description={`${toHM(r.start)} · ${r.place.dur} min`}
                    pinColor={c}
                    onCalloutPress={() => Linking.openURL(mapsLink(r.place))}
                  />
                ))}
              </React.Fragment>
            );
          })}
        </MapView>
        {picking && (
          <View style={st.toast}>
            <Text style={st.toastText}>Tap the map to pick position</Text>
          </View>
        )}
        {!!toast && !picking && (
          <View style={st.toast}><Text style={st.toastText}>{toast}</Text></View>
        )}
      </View>

      {/* Bottom Sheet */}
      <View style={st.panel}>
        <View style={st.header}>
          <View style={{ flex: 1 }}>
            <Text style={st.eyebrow}>{trip.travellers} TRAVELLERS · {trip.bookings.filter((b) => b.kind === 'hotel').length ? `${trip.bookings.filter((b) => b.kind === 'hotel').length} HOTEL(S)` : 'NO HOTEL BOOKED'}</Text>
            <Text style={st.h1}>{trip.name} ({days.length}d)</Text>
          </View>
          <Pressable style={st.ghostBtn} onPress={() => setSheet('settings')}><Text style={st.ghostText}>Settings</Text></Pressable>
        </View>

        <View style={st.tabs}>
          {(['plan', 'bookings', 'money'] as const).map((t) => (
            <Pressable key={t} onPress={() => setTab(t)} style={[st.tabBtn, tab === t && st.tabActive]}>
              <Text style={[st.tabText, tab === t && st.tabTextActive]}>{t.toUpperCase()}</Text>
            </Pressable>
          ))}
        </View>

        <ScrollView style={st.scroll} contentContainerStyle={{ paddingBottom: 28 }}>
          {tab === 'plan' && (
            <>
              <View style={st.row}>
                <Pressable style={[st.primaryBtn, { flex: 1 }]} onPress={() => runPlan(trip.weight)}>
                  <Text style={st.primaryText}>{trip.planned ? 'Plan again' : 'Smart Auto-Plan'}</Text>
                </Pressable>
                <Pressable style={st.ghostBtn} onPress={() => openPlaceEditor()}>
                  <Text style={st.ghostText}>+ Add place</Text>
                </Pressable>
              </View>
              <View style={st.row}>
                {(['Fastest', 'Balanced', 'Cheapest'] as const).map((lbl, idx) => (
                  <Pressable key={lbl} onPress={() => (trip.planned ? runPlan(idx as 0 | 1 | 2) : setTrip((t) => ({ ...t, weight: idx as 0 | 1 | 2 })))}
                    style={[st.chip, trip.weight === idx && st.chipActive]}>
                    <Text style={[st.chipText, trip.weight === idx && st.chipTextActive]}>{lbl}</Text>
                  </Pressable>
                ))}
              </View>
              {summary && (
                <View style={st.card}>
                  <Text style={st.cardTitle}>
                    Saved {hm(Math.max(0, summary.savedMin))} · ¥{Math.max(0, summary.savedYen).toLocaleString()}
                  </Text>
                  <Text style={st.note}>
                    {summary.tokyoOnly ? summary.pass.best.label : `Estimated local transit across cities: ¥${summary.pass.payg.toLocaleString()}/person`}
                  </Text>
                </View>
              )}

              {trip.bookings.filter((b) => b.kind === 'hotel').length === 0 && (
                <View style={st.card}>
                  <Text style={st.cardTitle}>No hotel booked — find stays for your activities</Text>
                  {localHotelSuggestions(trip).map((s, idx) => (
                    <View key={idx} style={{ marginTop: 8 }}>
                      <Text style={st.stopName}>{s.hotelIdea} ({fmtDay(s.checkIn)}–{fmtDay(s.checkOut)})</Text>
                      <Text style={st.note}>{s.why}</Text>
                      <View style={[st.row, { marginTop: 4, marginBottom: 0 }]}>
                        <Pressable style={st.chip} onPress={() => Linking.openURL(s.bookingUrl)}><Text style={st.chipText}>Booking.com ↗</Text></Pressable>
                        <Pressable style={st.chip} onPress={() => Linking.openURL(s.tripUrl)}><Text style={st.chipText}>Trip.com ↗</Text></Pressable>
                      </View>
                    </View>
                  ))}
                </View>
              )}

              {sims.map((s, i) => (
                <View key={s.date} style={st.section}>
                  <Text style={st.dayTitle}>● Day {i + 1} · {fmtDay(s.date)} ({hm(s.moveMin)})</Text>
                  {s.rows.map((r) => (
                    <View key={r.place.id} style={st.stopRow}>
                      <Text style={st.time}>{toHM(r.start)}</Text>
                      <View style={{ flex: 1 }}>
                        <Text style={st.stopName}>{r.place.name}</Text>
                        <Text style={st.note}>{r.leg.mode} {r.leg.min}m · {r.place.dur}m visit</Text>
                      </View>
                      <Pressable style={st.chip} onPress={() => Linking.openURL(mapsLink(r.place))}><Text style={st.chipText}>Go</Text></Pressable>
                      <Pressable style={st.chip} onPress={() => movePrompt(r.place.id, r.place.name)}><Text style={st.chipText}>•••</Text></Pressable>
                    </View>
                  ))}
                  {!s.rows.length && <Text style={st.note}>Nothing scheduled yet.</Text>}
                </View>
              ))}

              {outsideBookings.length > 0 && (
                <View style={st.section}>
                  <Text style={[st.dayTitle, { color: '#B3261E' }]}>Outside your dates ({outsideBookings.length})</Text>
                  {outsideBookings.map(({ e }, k) => (
                    <Text key={k} style={st.note}>{fmtDay(e.date)} {e.time} · {e.where}</Text>
                  ))}
                </View>
              )}

              {trip.unplaced.length > 0 && (
                <View style={st.section}>
                  <Text style={[st.dayTitle, { color: '#B3261E' }]}>Did not fit ({trip.unplaced.length})</Text>
                  {trip.unplaced.map((id) => {
                    const p = byId.get(id);
                    return p ? (
                      <View key={id} style={st.stopRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={st.stopName}>{p.name}</Text>
                          <Text style={st.note}>{trip.unplacedWhy?.[id]}</Text>
                        </View>
                        <Pressable style={st.chip} onPress={() => movePrompt(id, p.name)}><Text style={st.chipText}>•••</Text></Pressable>
                      </View>
                    ) : null;
                  })}
                </View>
              )}

              <View style={st.section}>
                <Text style={st.dayTitle}>Wishlist ({trip.wishlist.length})</Text>
                {trip.wishlist.map((id) => {
                  const p = byId.get(id);
                  return p ? (
                    <View key={id} style={st.stopRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={st.stopName}>{p.name}</Text>
                        <Text style={st.note}>{p.city ?? 'Japan'} · {p.dur} min</Text>
                      </View>
                      <Pressable style={st.chip} onPress={() => movePrompt(id, p.name)}><Text style={st.chipText}>Move</Text></Pressable>
                    </View>
                  ) : null;
                })}
              </View>
            </>
          )}

          {tab === 'bookings' && (
            <View style={st.section}>
              <Pressable style={st.primaryBtn} onPress={() => setSheet('import')}><Text style={st.primaryText}>Import confirmation email</Text></Pressable>
              {sync && (
                <View style={[st.card, { marginTop: 10 }]}>
                  <Text style={st.cardTitle}>Forwarding: {sync.inboundEmail}</Text>
                  <Text style={st.note}>Code: {sync.tripId}</Text>
                  <Pressable style={[st.chip, { marginTop: 6, alignSelf: 'flex-start' }]} onPress={() => handleJoinOrPull()}>
                    <Text style={st.chipText}>Check forwarded emails</Text>
                  </Pressable>
                </View>
              )}
              {trip.bookings.map((b: Booking) => (
                <View key={b.id} style={st.card}>
                  <Text style={st.cardTitle}>{b.title} {b.ref ? `(${b.ref})` : ''}</Text>
                  {b.events.map((e, i) => <Text key={i} style={st.note}>{e.type} {fmtDay(e.date)} {e.time} · {e.where}</Text>)}
                  <Pressable onPress={() => setTrip((t) => removeBooking(t, b.id))}><Text style={{ color: '#B3261E', marginTop: 4 }}>Remove</Text></Pressable>
                </View>
              ))}
            </View>
          )}

          {tab === 'money' && (
            <View style={st.section}>
              <Text style={st.dayTitle}>Add expense</Text>
              <TextInput style={st.input} placeholder="What (e.g. Ramen)" value={expWhat} onChangeText={setExpWhat} />
              <View style={st.row}>
                <TextInput style={[st.input, { flex: 1 }]} keyboardType="numeric" placeholder="Amount" value={expAmt} onChangeText={setExpAmt} />
                {(['JPY', 'AUD', 'USD'] as const).map((c) => (
                  <Pressable key={c} style={[st.chip, expCurr === c && st.chipActive]} onPress={() => setExpCurr(c)}>
                    <Text style={[st.chipText, expCurr === c && st.chipTextActive]}>{c}</Text>
                  </Pressable>
                ))}
              </View>
              <View style={st.row}>
                {wallet.people.map((person, i) => (
                  <Pressable key={i} style={[st.chip, expPaidBy === i && st.chipActive]} onPress={() => setExpPaidBy(i)}>
                    <Text style={[st.chipText, expPaidBy === i && st.chipTextActive]}>Paid by {person}</Text>
                  </Pressable>
                ))}
              </View>
              <Pressable style={st.primaryBtn} onPress={() => {
                const amt = parseFloat(expAmt);
                if (!expWhat.trim() || !Number.isFinite(amt) || amt <= 0) return;
                setWallet((w) => ({
                  ...w,
                  expenses: [{ id: newId('x'), what: expWhat.trim(), amount: amt, currency: expCurr, paidBy: expPaidBy < w.people.length ? expPaidBy : 0, split: w.people.map((_, i) => i), date: trip.start }, ...w.expenses],
                }));
                setExpWhat(''); setExpAmt('');
              }}><Text style={st.primaryText}>Add cost</Text></Pressable>

              <Text style={[st.dayTitle, { marginTop: 14 }]}>Settle up</Text>
              {transfers.length ? transfers.map((t, i) => (
                <Text key={i} style={st.stopName}>{wallet.people[t.from]} pays {wallet.people[t.to]} {fmtYen(t.yen)}</Text>
              )) : <Text style={st.note}>Everyone is even.</Text>}
              {wallet.expenses.map((ex) => (
                <View key={ex.id} style={st.stopRow}>
                  <Text style={{ flex: 1 }}>{ex.what} ({fmtYen(toYen(ex.amount, ex.currency, wallet.rates))})</Text>
                  <Pressable onPress={() => setWallet((w) => ({ ...w, expenses: w.expenses.filter((x) => x.id !== ex.id) }))}><Text style={{ color: '#B3261E' }}>Delete</Text></Pressable>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      </View>

      {/* Add / Edit Place Modal */}
      <Modal visible={sheet === 'add'} animationType="slide">
        <SafeAreaView style={st.modal}>
          <View style={st.header}>
            <Text style={st.h1}>{editing ? 'Edit place' : 'Add place in Japan'}</Text>
            <Pressable onPress={() => setSheet('none')}><Text style={st.ghostText}>Close</Text></Pressable>
          </View>
          <ScrollView style={{ padding: 16 }}>
            <View style={st.row}>
              <TextInput style={[st.input, { flex: 1 }]} placeholder="Search Google Places / Japan..." value={searchQ} onChangeText={setSearchQ} />
              <Pressable style={st.ghostBtn} onPress={runPlaceSearch}><Text style={st.ghostText}>Search</Text></Pressable>
            </View>
            {liveHits.map((h) => (
              <Pressable key={h.id} style={st.card} onPress={() => {
                setPlaceName(h.name); setPlaceLat(String(h.lat)); setPlaceLng(String(h.lng)); setLiveHits([]);
              }}>
                <Text style={st.stopName}>{h.name}</Text>
                <Text style={st.note}>{h.subtitle}</Text>
              </Pressable>
            ))}
            <TextInput style={st.input} placeholder="Name" value={placeName} onChangeText={setPlaceName} />
            <View style={st.row}>
              <TextInput style={[st.input, { flex: 1 }]} placeholder="Lat" value={placeLat} onChangeText={setPlaceLat} />
              <TextInput style={[st.input, { flex: 1 }]} placeholder="Lng" value={placeLng} onChangeText={setPlaceLng} />
            </View>
            <Pressable style={[st.ghostBtn, { marginBottom: 10 }]} onPress={() => { setSheet('none'); setPicking(true); }}>
              <Text style={st.ghostText}>Tap the map to set position</Text>
            </Pressable>
            <TextInput style={st.input} placeholder="Minutes there" keyboardType="numeric" value={placeDur} onChangeText={setPlaceDur} />
            <Pressable style={st.primaryBtn} onPress={handleSaveCustomPlace}>
              <Text style={st.primaryText}>{editing ? 'Save changes' : 'Add custom place'}</Text>
            </Pressable>

            {!editing && (
              <>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 12 }}>
                  {['All', 'Tokyo', 'Kyoto', 'Osaka', 'Nara', 'Hakone', 'Hiroshima', 'Kanazawa', 'Sapporo', 'Fukuoka'].map((c) => (
                    <Pressable key={c} style={[st.chip, cityFilter === c && st.chipActive, { marginRight: 6 }]} onPress={() => setCityFilter(c)}>
                      <Text style={[st.chipText, cityFilter === c && st.chipTextActive]}>{c}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
                {CATALOGUE.filter((p) => (cityFilter === 'All' || (p.city ?? 'Tokyo') === cityFilter) && (!searchQ.trim() || p.name.toLowerCase().includes(searchQ.toLowerCase()))).map((p) => (
                  <View key={p.id} style={st.stopRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={st.stopName}>{p.name}</Text>
                      <Text style={st.note}>{p.city} · {p.area}</Text>
                    </View>
                    <Pressable style={st.chip} onPress={() => { setTrip((t) => addPlace(t, { ...p })); setSheet('none'); flash(`${p.name} added`); }}>
                      <Text style={st.chipText}>Add</Text>
                    </Pressable>
                  </View>
                ))}
              </>
            )}
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* Import Booking Modal */}
      <Modal visible={sheet === 'import'} animationType="slide">
        <SafeAreaView style={st.modal}>
          <View style={st.header}>
            <Text style={st.h1}>Import booking</Text>
            <Pressable onPress={() => setSheet('none')}><Text style={st.ghostText}>Close</Text></Pressable>
          </View>
          <View style={{ padding: 16 }}>
            <TextInput style={[st.input, { height: 200, textAlignVertical: 'top' }]} multiline placeholder="Paste flight or hotel confirmation email..." value={emailText} onChangeText={setEmailText} />
            <Pressable style={st.primaryBtn} onPress={handleImportEmail}><Text style={st.primaryText}>Read & add booking</Text></Pressable>
          </View>
        </SafeAreaView>
      </Modal>

      {/* Settings Modal */}
      <Modal visible={sheet === 'settings'} animationType="slide">
        <SafeAreaView style={st.modal}>
          <View style={st.header}>
            <Text style={st.h1}>Settings</Text>
            <Pressable onPress={() => setSheet('none')}><Text style={st.ghostText}>Close</Text></Pressable>
          </View>
          <ScrollView style={{ padding: 16 }}>
            <Text style={st.dayTitle}>Trip dates (YYYY-MM-DD)</Text>
            <View style={st.row}>
              <TextInput style={[st.input, { flex: 1 }]} value={trip.start} onChangeText={(v) => { if (isISO(v)) setTrip((t) => setDates(t, v, t.end < v ? v : t.end)); }} />
              <TextInput style={[st.input, { flex: 1 }]} value={trip.end} onChangeText={(v) => { if (isISO(v)) setTrip((t) => setDates(t, t.start, v)); }} />
            </View>
            <Text style={st.note}>Daily routes start and end at your booked hotels for each day (checkout → checkin on transition days). Add hotels in Bookings.</Text>
            <Text style={[st.dayTitle, { marginTop: 12 }]}>Google Places API key (optional)</Text>
            <TextInput style={st.input} secureTextEntry placeholder="AIza..." value={googleKey} onChangeText={(v) => { setGoogleKey(v.trim()); AsyncStorage.setItem(GKEY, v.trim()).catch(() => {}); }} />
            <Text style={[st.dayTitle, { marginTop: 12 }]}>Sync & Email Forwarding Server</Text>
            <TextInput style={st.input} placeholder="http://localhost:8787" value={serverUrl} onChangeText={setServerUrl} />
            <View style={st.row}>
              <Pressable style={[st.primaryBtn, { flex: 1 }]} onPress={handleConnectSync}><Text style={st.primaryText}>Create sync address</Text></Pressable>
            </View>
            <View style={st.row}>
              <TextInput style={[st.input, { flex: 1 }]} placeholder="Join code (e.g. ab12cd34)" value={joinCode} onChangeText={setJoinCode} />
              <Pressable style={st.ghostBtn} onPress={() => handleJoinOrPull(joinCode)}><Text style={st.ghostText}>Join</Text></Pressable>
            </View>
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F4EDE0' },
  mapBox: { height: '38%', position: 'relative' },
  panel: { flex: 1, backgroundColor: '#FBF7EE', borderTopLeftRadius: 18, borderTopRightRadius: 18, marginTop: -12, borderTopWidth: 1, borderColor: '#d9cfbd' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderColor: '#d9cfbd' },
  eyebrow: { fontSize: 11, color: '#5F6370', letterSpacing: 0.5 },
  h1: { fontSize: 22, fontWeight: '700', color: '#1F2A44' },
  tabs: { flexDirection: 'row', borderBottomWidth: 1, borderColor: '#d9cfbd', paddingHorizontal: 16, gap: 18 },
  tabBtn: { paddingVertical: 10, borderBottomWidth: 2, borderColor: 'transparent' },
  tabActive: { borderColor: '#B3261E' },
  tabText: { color: '#5F6370', fontWeight: '600', fontSize: 13 },
  tabTextActive: { color: '#1F2A44' },
  scroll: { flex: 1, paddingHorizontal: 16, paddingTop: 12 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 10, flexWrap: 'wrap' },
  primaryBtn: { backgroundColor: '#B3261E', paddingVertical: 12, paddingHorizontal: 16, borderRadius: 8, alignItems: 'center' },
  primaryText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  ghostBtn: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#d9cfbd', paddingVertical: 10, paddingHorizontal: 12, borderRadius: 8 },
  ghostText: { color: '#1F2A44', fontWeight: '600' },
  chip: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#d9cfbd', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  chipActive: { backgroundColor: '#1F2A44', borderColor: '#1F2A44' },
  chipText: { fontSize: 12, color: '#1F2A44' },
  chipTextActive: { color: '#fff' },
  card: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#d9cfbd', borderRadius: 10, padding: 10, marginBottom: 8 },
  cardTitle: { fontWeight: '700', color: '#1F2A44', fontSize: 14 },
  section: { marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderColor: '#efe6d4' },
  dayTitle: { fontSize: 15, fontWeight: '700', color: '#1F2A44', marginBottom: 6 },
  stopRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7, borderBottomWidth: 1, borderColor: '#efe6d4' },
  time: { width: 42, fontSize: 12, color: '#5F6370', fontVariant: ['tabular-nums'] },
  stopName: { fontSize: 14, fontWeight: '600', color: '#1F2A44' },
  note: { fontSize: 12, color: '#5F6370' },
  input: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#d9cfbd', borderRadius: 8, padding: 10, marginBottom: 10, color: '#1F2A44' },
  modal: { flex: 1, backgroundColor: '#FBF7EE' },
  toast: { position: 'absolute', top: 12, alignSelf: 'center', backgroundColor: '#1F2A44', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  toastText: { color: '#fff', fontSize: 13 },
});
