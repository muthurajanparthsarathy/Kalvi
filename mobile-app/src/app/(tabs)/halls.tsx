/**
 * Halls: ask first, then show. The first frame is a search — the date (needed), how many seats, the facilities and the
 * session (both optional). "Search halls" opens the second frame: only the halls that fit, each as a photo card with
 * its sessions. Pick sessions (or FN / AN / Full day in one tap), then Book now → the event's name and head-count.
 */
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useMemo, useState } from 'react';
import { router } from 'expo-router';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Empty, Failed, Screen, ScreenTitle } from '@/components/screen';
import { BookSheet, HallCard, type Pick } from '@/components/hall';
import { ChipSet, DateField, SelectField } from '@/components/form';
import { Button, Card, Icon, Press, Skeleton, T } from '@/components/ui';
import { api } from '@/lib/api';
import { clockRange, fullDay, todayIso, when } from '@/lib/format';
import { facilityName, isFree, sessionName, SEATS, type HallDay, type HallVocab } from '@/lib/hall';
import { rise } from '@/theme/motion';
import { C, F, R } from '@/theme/tokens';

const HERO = 'https://images.unsplash.com/photo-1505373877841-8d25f7d46678?w=900&q=72&auto=format&fit=crop';
const DEFAULT_FACILITIES = ['projector', 'mic', 'sound', 'ac', 'wifi', 'stage', 'podium', 'video'];

export default function Halls() {
  const today = todayIso();
  const [date, setDate] = useState(today);
  const [seats, setSeats] = useState('');
  const [facs, setFacs] = useState<string[]>([]);
  const [session, setSession] = useState('');
  const [searched, setSearched] = useState(false);
  const [pick, setPick] = useState<Pick | null>(null);
  const [booking, setBooking] = useState(false);

  const day = date && date >= today ? date : today;
  const vocab = useQuery({ queryKey: ['hall', 'vocab'], queryFn: () => api.get<HallVocab>('/hall/vocab'), staleTime: 60_000 });
  const q = useQuery({ queryKey: ['hall', 'day', day], queryFn: () => api.get<HallDay>('/hall/day', { date: day }), refetchInterval: 60_000 });
  const v = vocab.data;
  const facOptions = useMemo(() => (v?.facilities.filter((f) => !f.archived).map((f) => f.code) ?? DEFAULT_FACILITIES).map((c) => ({ code: c, label: facilityName(c, v) })), [v]);
  const slotLabel = (s: { startsAt: string; endsAt: string }) => `${sessionName(s.startsAt, s.endsAt)} · ${clockRange(s.startsAt, s.endsAt)}`;
  const slots = q.data?.slots ?? [];
  const at = slots.findIndex((s) => slotLabel(s) === session);
  const range = SEATS.find((x) => x.label === seats);
  const wantedKey = facs.map((l) => facOptions.find((f) => f.label === l)?.code ?? '').join(',');

  const halls = useMemo(
    () =>
      (q.data?.halls ?? []).filter(
        (h) => (!range || (h.capacity >= range.min && h.capacity <= range.max)) && wantedKey.split(',').filter(Boolean).every((f) => h.facilities.includes(f)) && (at < 0 || (h.cells[at] ? isFree(h.cells[at]) : false)),
      ),
    [q.data, range, wantedKey, at],
  );

  const onPick = (hallId: string, i: number) =>
    setPick((cur) => {
      const h = q.data?.halls.find((x) => x.id === hallId);
      if (!h) return cur;
      if (!cur || cur.hallId !== hallId) return { hallId, from: i, to: i };
      // Tapping a picked session lets go of it; another extends the pick when every session between is free.
      if (i >= cur.from && i <= cur.to) return cur.from === cur.to ? null : i === cur.to ? { ...cur, to: i - 1 } : i === cur.from ? { ...cur, from: i + 1 } : { ...cur, to: i - 1 };
      const from = Math.min(cur.from, i);
      const to = Math.max(cur.to, i);
      return h.cells.slice(from, to + 1).every(isFree) ? { hallId, from, to } : { hallId, from: i, to: i };
    });
  const onRange = (hallId: string, from: number, to: number) => setPick((cur) => (cur && cur.hallId === hallId && cur.from === from && cur.to === to ? null : { hallId, from, to }));
  const search = () => {
    setDate(day);
    setPick(null);
    setSearched(true);
  };
  const clear = () => (setDate(today), setSeats(''), setFacs([]), setSession(''), setPick(null));
  const pickedHall = pick ? q.data?.halls.find((h) => h.id === pick.hallId) : undefined;

  if (!searched) {
    return (
      <Screen onRefresh={() => q.refetch()}>
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
          <BookingsButton />
        </View>
        <Animated.View entering={rise(0, 0, 10)} style={{ borderRadius: R.xl, overflow: 'hidden', height: 190 }}>
          <Image source={{ uri: HERO }} contentFit="cover" transition={500} cachePolicy="memory-disk" style={{ position: 'absolute', width: '100%', height: '100%' }} accessibilityIgnoresInvertColors />
          <LinearGradient colors={['rgba(0,0,0,0.05)', 'rgba(16,12,10,0.78)']} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
          <View style={{ flex: 1, justifyContent: 'flex-end', padding: 18, gap: 4 }}>
            <T v="display" style={{ color: C.white, fontSize: 28, lineHeight: 33 }}>Find the perfect hall</T>
            <T v="small" style={{ color: 'rgba(255,255,255,0.85)' }}>Tell us when and how many — we’ll show only the halls that fit.</T>
          </View>
        </Animated.View>

        <Animated.View entering={rise(1, 60)}>
          <Card style={{ gap: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Icon name="search" size={17} color={C.accent} />
                <T v="heading">Search for a hall</T>
              </View>
              <Press haptic="select" onPress={clear}>
                <T v="label" style={{ color: C.placement, fontFamily: F.semibold }}>Clear all</T>
              </Press>
            </View>
            <DateField label="Date" required value={date} onChange={(d) => setDate(d && d >= today ? d : today)} />
            <SelectField label="Seats needed" value={seats} options={SEATS.map((x) => x.label)} onChange={setSeats} placeholder="Any number of seats" />
            <ChipSet label="Facilities (optional)" value={facs} options={facOptions.map((f) => f.label)} onChange={setFacs} />
            <SelectField label="Session (optional)" value={session} options={slots.map(slotLabel)} onChange={setSession} placeholder={q.isPending ? 'Loading sessions…' : 'Any session'} />
            <Button label="Search halls" icon="search" onPress={search} style={{ backgroundColor: C.accent }} />
          </Card>
        </Animated.View>
      </Screen>
    );
  }

  const chips = [when(day), seats ? `${seats} seats` : 'Any seats', ...facs, session ? session : null].filter((x): x is string => !!x);
  return (
    <Screen onRefresh={() => q.refetch()}>
      <ScreenTitle title="Halls" sub={q.data ? `${halls.length} hall${halls.length === 1 ? '' : 's'} found · ${fullDay(day)}` : 'Searching…'} right={<BookingsButton />} />
      <Card style={{ gap: 10, backgroundColor: C.subtle }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <T v="strong" style={{ fontSize: 13.5 }}>Search filters</T>
          <Press haptic="select" onPress={() => setSearched(false)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 32, paddingHorizontal: 12, borderRadius: R.pill, backgroundColor: C.surface, borderWidth: 1, borderColor: C.card }}>
            <Icon name="chevron-back" size={14} color={C.ink2} />
            <T v="strong" style={{ fontSize: 13 }}>Edit search</T>
          </Press>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {chips.map((c) => (
            <View key={c} style={{ height: 26, paddingHorizontal: 10, borderRadius: R.pill, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, justifyContent: 'center' }}>
              <T v="label" style={{ fontSize: 12, color: C.ink2 }}>{c}</T>
            </View>
          ))}
        </View>
      </Card>

      {q.isError ? (
        <Failed message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <View style={{ gap: 12 }}>{[0, 1].map((i) => <Skeleton key={i} h={330} r={20} />)}</View>
      ) : !halls.length ? (
        <Empty art={<Icon name="business-outline" size={56} color={C.ink5} />} title="No hall fits" body="Nothing matches this search on this day — try a bigger seat range, fewer facilities or another day." action={{ label: 'Edit search', onPress: () => setSearched(false) }} />
      ) : (
        <View style={{ gap: 14 }}>
          {halls.map((h, i) => (
            <HallCard key={h.id} h={h} slots={q.data!.slots} pick={pick} vocab={v} index={i} onPick={(s) => onPick(h.id, s)} onRange={(a, b) => onRange(h.id, a, b)} onBook={() => pick?.hallId === h.id && setBooking(true)} />
          ))}
        </View>
      )}

      {booking && pick && pickedHall && q.data && (
        <BookSheet
          hall={pickedHall}
          date={day}
          dateLabel={when(day)}
          startsAt={q.data.slots[pick.from]!.startsAt}
          endsAt={q.data.slots[pick.to]!.endsAt}
          count={pick.to - pick.from + 1}
          vocab={v}
          onClose={() => setBooking(false)}
          onDone={() => {
            setBooking(false);
            setPick(null);
            void q.refetch();
          }}
        />
      )}
    </Screen>
  );
}

/** Opens My bookings. */
function BookingsButton() {
  return (
    <Press haptic="select" onPress={() => router.push('/bookings')} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 14, borderRadius: R.pill, backgroundColor: C.surface, borderWidth: 1, borderColor: C.card }}>
      <Icon name="calendar-outline" size={15} color={C.ink2} />
      <T v="strong" style={{ fontSize: 13 }}>My bookings</T>
    </Press>
  );
}
