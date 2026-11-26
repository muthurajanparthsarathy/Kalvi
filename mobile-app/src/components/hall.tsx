/**
 * Hall booking pieces: a hall as a photo card (what it is, what it has, its sessions as tiles, FN / AN / Full day in one
 * tap, Book now) and the sheet that asks the event's name and head-count, tells how it will be confirmed, and books.
 */
import { useMutation, useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { api, ApiError } from '@/lib/api';
import { clock, clockRange } from '@/lib/format';
import { useSession } from '@/lib/session';
import { facilityName, freeCount, hallPhoto, isFree, kindName, NEED_DEFAULTS, sessionName, type DayHall, type HallBooking, type HallCheck, type HallSlot, type HallVocab } from '@/lib/hall';
import { rise } from '@/theme/motion';
import { C, F, lift, R } from '@/theme/tokens';
import { ChipSet, Sheet, TextField } from './form';
import { Button, Card, Icon, Pill, Press, Skeleton, T } from './ui';

export type Pick = { hallId: string; from: number; to: number };

/** Sessions that start before noon (FN), from noon on (AN), and the whole day. */
function groupsOf(slots: HallSlot[]) {
  const fn = slots.flatMap((s, i) => (s.startsAt < '12:00' ? [i] : []));
  const an = slots.flatMap((s, i) => (s.startsAt >= '12:00' ? [i] : []));
  const mk = (label: string, ix: number[]) => (ix.length ? [{ label, from: ix[0]!, to: ix[ix.length - 1]!, time: clockRange(slots[ix[0]!]!.startsAt, slots[ix[ix.length - 1]!]!.endsAt) }] : []);
  return [...mk('FN', fn), ...mk('AN', an), ...(fn.length && an.length ? mk('Full day', [...fn, ...an]) : [])];
}

export function HallCard({
  h,
  slots,
  pick,
  vocab,
  index,
  onPick,
  onRange,
  onBook,
}: {
  h: DayHall;
  slots: HallSlot[];
  pick: Pick | null;
  vocab?: HallVocab;
  index: number;
  onPick: (i: number) => void;
  onRange: (from: number, to: number) => void;
  onBook: () => void;
}) {
  const free = freeCount(h);
  const mine = pick?.hallId === h.id ? pick : null;
  const instant = h.approval === 'INSTANT' || h.instantForYou;
  const groups = groupsOf(slots);
  const facs = h.facilities.slice(0, 4);
  return (
    <Animated.View entering={rise(index, 60)}>
      <Card padded={false} style={{ overflow: 'hidden', borderColor: mine ? C.accent : C.line, borderWidth: mine ? 1.5 : 1 }}>
        <View style={{ height: 150 }}>
          <Image source={{ uri: hallPhoto(h) }} contentFit="cover" transition={400} cachePolicy="memory-disk" style={{ width: '100%', height: '100%', backgroundColor: C.shell }} accessibilityIgnoresInvertColors />
          <View style={{ position: 'absolute', left: 12, top: 12, height: 26, paddingHorizontal: 10, borderRadius: R.pill, backgroundColor: 'rgba(255,255,255,0.95)', justifyContent: 'center' }}>
            <T v="label" style={{ color: C.ink, fontFamily: F.semibold, fontSize: 12 }}>{kindName(h.kind, vocab)}</T>
          </View>
          <View style={{ position: 'absolute', right: 12, top: 12, height: 26, paddingHorizontal: 10, borderRadius: R.pill, backgroundColor: instant ? C.accent : 'rgba(255,255,255,0.95)', flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <Icon name={instant ? 'flash' : 'lock-closed-outline'} size={12} color={instant ? C.white : C.ink2} />
            <T v="label" style={{ color: instant ? C.white : C.ink2, fontFamily: F.semibold, fontSize: 12 }}>{instant ? 'Instant' : 'Needs approval'}</T>
          </View>
        </View>
        <View style={{ padding: 16, gap: 12 }}>
          <View style={{ gap: 3 }}>
            <T v="heading" numberOfLines={1}>{h.name}</T>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Icon name="location-outline" size={14} color={C.accent} />
              <T v="small" numberOfLines={1} style={{ flex: 1 }}>{[h.building, h.floor, h.department ? `${h.department.code}’s` : null].filter(Boolean).join(' · ') || 'Whole college'}</T>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Icon name="people-outline" size={14} color={C.ink3} />
              <T v="strong" style={{ fontSize: 13.5 }}>{h.capacity} seats</T>
            </View>
          </View>
          {facs.length > 0 && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {facs.map((f) => (
                <View key={f} style={{ height: 24, paddingHorizontal: 9, borderRadius: R.pill, backgroundColor: C.shell, justifyContent: 'center' }}>
                  <T v="label" style={{ fontSize: 11.5, color: C.ink2 }}>{facilityName(f, vocab)}</T>
                </View>
              ))}
              {h.facilities.length > 4 && (
                <View style={{ height: 24, paddingHorizontal: 9, borderRadius: R.pill, backgroundColor: C.shell, justifyContent: 'center' }}>
                  <T v="label" style={{ fontSize: 11.5, color: C.ink3 }}>+{h.facilities.length - 4}</T>
                </View>
              )}
            </View>
          )}

          {!h.active ? (
            <View style={{ padding: 12, borderRadius: R.md, backgroundColor: C.warnWash }}>
              <T v="small" style={{ color: '#8A5200' }}>Inactive — {h.pauseNote || 'not taking bookings right now'}</T>
            </View>
          ) : h.closed ? (
            <View style={{ padding: 12, borderRadius: R.md, backgroundColor: C.shell }}>
              <T v="small">Closed — {h.closed}</T>
            </View>
          ) : (
            <View style={{ gap: 10, padding: 12, borderRadius: R.md, backgroundColor: C.subtle, borderWidth: 1, borderColor: C.line }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <T v="strong" style={{ fontSize: 13.5 }}>Sessions</T>
                <T v="small">{free} of {h.cells.length} free</T>
              </View>
              {h.canBook && groups.length > 0 && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {groups.map((g) => {
                    const ok = h.cells.slice(g.from, g.to + 1).every(isFree);
                    const on = !!mine && mine.from === g.from && mine.to === g.to;
                    return (
                      <Press key={g.label} haptic="select" disabled={!ok} onPress={() => onRange(g.from, g.to)} style={{ height: 32, paddingHorizontal: 12, borderRadius: R.pill, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: on ? C.accent : C.surface, borderWidth: 1, borderColor: on ? C.accent : C.card, opacity: ok ? 1 : 0.4 }}>
                        <T v="strong" style={{ fontSize: 13, color: on ? C.white : C.ink }}>{g.label}</T>
                        <T v="small" style={{ fontSize: 11, color: on ? 'rgba(255,255,255,0.8)' : C.ink4 }}>{g.time}</T>
                      </Press>
                    );
                  })}
                </View>
              )}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {h.cells.map((c, i) => {
                  const on = !!mine && i >= mine.from && i <= mine.to;
                  const can = h.canBook && isFree(c);
                  const taken = c.state === 'booked' || c.state === 'pending';
                  return (
                    <Press
                      key={c.slotId}
                      haptic="select"
                      disabled={!can}
                      scaleTo={0.95}
                      onPress={() => onPick(i)}
                      style={{
                        minWidth: 84,
                        paddingVertical: 8,
                        paddingHorizontal: 10,
                        borderRadius: R.sm,
                        alignItems: 'center',
                        backgroundColor: on ? C.accent : taken ? C.dangerWash : can ? C.surface : C.shell,
                        borderWidth: 1,
                        borderColor: on ? C.accent : taken ? '#F2C9C3' : can ? C.accent : C.card,
                        opacity: can || on || taken ? 1 : 0.55,
                      }}
                    >
                      <T v="strong" style={{ fontSize: 13, color: on ? C.white : taken ? C.danger : C.ink }}>{clock(c.startsAt)}</T>
                      <T v="small" style={{ fontSize: 11, color: on ? 'rgba(255,255,255,0.85)' : taken ? C.danger : can ? C.accent : C.ink4 }}>{on ? 'Picked' : c.state === 'free' && !c.over ? 'Free' : c.over || c.state === 'past' ? 'Over' : taken ? (c.booking?.mine ? 'Yours' : 'Booked') : 'Closed'}</T>
                    </Press>
                  );
                })}
              </View>
              {!h.canBook && <T v="small">You can’t book this hall.</T>}
            </View>
          )}

          {mine && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Icon name="checkmark-circle" size={16} color={C.accent} />
              <T v="small" style={{ flex: 1, color: C.accentInk, fontFamily: F.medium }}>
                {sessionName(slots[mine.from]!.startsAt, slots[mine.to]!.endsAt)} · {clockRange(slots[mine.from]!.startsAt, slots[mine.to]!.endsAt)} · {mine.to - mine.from + 1} session{mine.to === mine.from ? '' : 's'} chosen
              </T>
            </View>
          )}
          <Button label={mine ? 'Book now' : 'Choose a session'} icon={mine ? 'calendar' : 'time-outline'} onPress={onBook} disabled={!mine || !h.canBook || !h.active || !!h.closed} style={mine ? { backgroundColor: C.accent } : undefined} />
        </View>
      </Card>
    </Animated.View>
  );
}

/** The same form as on the web: the event, people expected, what it needs, purpose, contact and notes — then how it will be confirmed. */
export function BookSheet({ hall, date, dateLabel, startsAt, endsAt, count, vocab, onClose, onDone }: { hall: DayHall; date: string; dateLabel: string; startsAt: string; endsAt: string; count: number; vocab?: HallVocab; onClose: () => void; onDone: () => void }) {
  const { me } = useSession();
  const [title, setTitle] = useState('');
  const [people, setPeople] = useState('');
  const [needs, setNeeds] = useState<string[]>([]);
  const [purpose, setPurpose] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [done, setDone] = useState<HallBooking | null>(null);
  const options = useMemo(() => {
    const list = vocab ? [...vocab.ready, ...vocab.equipment].filter((x) => !x.archived).map((x) => ({ code: x.code, label: x.label })) : [];
    return list.length ? list : NEED_DEFAULTS.map(([code, label]) => ({ code, label }));
  }, [vocab]);
  const check = useQuery({ queryKey: ['hall', 'check', hall.id, date, startsAt, endsAt], queryFn: () => api.get<HallCheck>('/hall/check', { hallId: hall.id, date, startsAt, endsAt }) });
  const c = check.data;
  const n = Number(people) || 0;
  const ready = !!c?.ok && title.trim().length >= 3 && n > 0 && n <= hall.capacity;
  const book = useMutation({
    mutationFn: () =>
      api.post<HallBooking>('/hall/bookings', {
        hallId: hall.id,
        date,
        startsAt,
        endsAt,
        title: title.trim(),
        attendees: n,
        needs,
        purpose: purpose.trim() || null,
        contactName: contactName.trim() || null,
        contactPhone: contactPhone.trim() || null,
        notes: notes.trim() || null,
      }),
    onSuccess: (b) => setDone(b),
    onError: (e: Error) => {
      if (e instanceof ApiError && e.details?.length) setErrs(Object.fromEntries(e.details.map((d) => [d.path, d.message])));
      else setErrs({ _: e.message });
      void check.refetch();
    },
  });
  const close = () => (done ? onDone() : onClose());
  const hint = !c ? 'Checking…' : !c.ok ? 'Pick other sessions' : title.trim().length < 3 ? 'Name the event' : !n ? 'Say how many people' : n > hall.capacity ? `It seats ${hall.capacity}` : '';
  return (
    <Sheet open onClose={close} title={done ? 'Booking sent' : hall.name} height={780}>
      <ScrollView contentContainerStyle={{ padding: 18, gap: 14 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {done ? (
          <View style={{ alignItems: 'center', gap: 10, paddingVertical: 12 }}>
            <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: done.status === 'CONFIRMED' || done.status === 'APPROVED' ? C.okWash : C.warnWash, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={done.status === 'CONFIRMED' || done.status === 'APPROVED' ? 'checkmark' : 'hourglass-outline'} size={30} color={done.status === 'CONFIRMED' || done.status === 'APPROVED' ? C.ok : C.warn} />
            </View>
            <T v="title" style={{ textAlign: 'center' }}>{done.status === 'CONFIRMED' || done.status === 'APPROVED' ? 'Hall booked' : 'Waiting for approval'}</T>
            <T v="body" style={{ textAlign: 'center' }}>{hall.name} · {dateLabel} · {sessionName(startsAt, endsAt)} · {clockRange(startsAt, endsAt)}</T>
            <T v="label">Booking {done.code}</T>
            <Button label="View my bookings" icon="calendar-outline" onPress={() => (onDone(), router.push('/bookings'))} style={{ alignSelf: 'stretch', marginTop: 8 }} />
            <Button kind="soft" label="Done" onPress={onDone} style={{ alignSelf: 'stretch' }} />
          </View>
        ) : (
          <>
            <Card style={{ gap: 4, backgroundColor: C.accentWash, borderColor: C.accentWash }}>
              <T v="small" style={{ color: C.accentInk }}>{[kindName(hall.kind, vocab), hall.building, hall.floor, `${hall.capacity} seats`].filter(Boolean).join(' · ')}</T>
              <T v="strong" style={{ color: C.accentInk }}>{dateLabel} · {sessionName(startsAt, endsAt)} · {clockRange(startsAt, endsAt)} · {count} session{count === 1 ? '' : 's'}</T>
            </Card>
            {c?.ok && !!c.calendar?.length && (
              <View style={{ gap: 6, padding: 12, borderRadius: R.md, backgroundColor: C.warnWash }}>
                <T v="strong" style={{ fontSize: 13, color: '#8A5200' }}>On this day</T>
                {c.calendar.map((e) => (
                  <T key={e.id} v="small" style={{ color: '#8A5200' }}>
                    {e.type === 'HOLIDAY' ? 'Holiday' : e.type === 'VACATION' ? 'Vacation' : 'Event'} · {e.title}{e.note ? ` — ${e.note}` : ''}
                  </T>
                ))}
              </View>
            )}
            {check.isPending ? (
              <Skeleton h={44} r={12} />
            ) : c?.ok ? (
              <View style={{ gap: 6 }}>
                <Pill tone={c.instant ? 'ok' : 'warn'} label={c.instant ? 'Confirmed as soon as you book' : 'Needs approval'} />
                {!c.instant && !!c.approvers?.length && <T v="small">Goes to {c.approvers.join(' → ')}.</T>}
                {!c.instant && !!c.reasons?.length && <T v="small">{c.reasons.join(' · ')}</T>}
              </View>
            ) : (
              <View style={{ padding: 12, borderRadius: R.md, backgroundColor: C.dangerWash }}>
                <T v="small" style={{ color: C.danger }}>{c?.problem ?? (check.error as Error | null)?.message ?? 'This can’t be booked.'}</T>
              </View>
            )}
            <TextField label="Event" required value={title} onChange={setTitle} placeholder="e.g. Workshop on AI" maxLength={120} error={errs.title} />
            <TextField label="People expected" required value={people} onChange={(v) => setPeople(v.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" placeholder="How many?" hint={`${hall.name} seats ${hall.capacity}`} error={errs.attendees ?? (n > hall.capacity ? `${hall.name} seats ${hall.capacity}` : undefined)} />
            <ChipSet label="What it needs (optional)" hint="Tap what the event needs" value={needs.map((code) => options.find((o) => o.code === code)?.label ?? code)} options={options.map((o) => o.label)} onChange={(labels) => setNeeds(labels.map((l) => options.find((o) => o.label === l)?.code ?? l))} />
            <TextField label="Purpose (optional)" value={purpose} onChange={setPurpose} placeholder="What it’s for — guests, the audience" multiline rows={2} maxLength={500} />
            <TextField label="Contact person (optional)" value={contactName} onChange={setContactName} placeholder="Who the team calls" maxLength={80} />
            {!contactName && me && (
              <Press haptic="select" onPress={() => setContactName(me.user.name)} style={{ alignSelf: 'flex-start', marginTop: -8 }}>
                <T v="label" style={{ color: C.placement, fontFamily: F.semibold }}>I’m the contact</T>
              </Press>
            )}
            <TextField label="Contact phone (optional)" value={contactPhone} onChange={(v) => setContactPhone(v.replace(/[^\d+ ]/g, '').slice(0, 16))} keyboardType="phone-pad" placeholder="98xxx xxxxx" />
            <TextField label="Notes for the team (optional)" value={notes} onChange={setNotes} placeholder="e.g. 10 extra chairs near the stage" multiline rows={2} maxLength={500} />
            {errs._ && errs._ !== c?.problem && <T v="small" style={{ color: C.danger }}>{errs._}</T>}
            {!!hint && !ready && <T v="small" style={{ textAlign: 'center' }}>{hint}</T>}
            <Button label={c?.instant === false ? 'Send request' : 'Book now'} icon={c?.instant === false ? 'mail-outline' : 'checkmark'} loading={book.isPending} disabled={!ready} onPress={() => (setErrs({}), book.mutate())} style={{ backgroundColor: C.accent, ...lift(2) }} />
          </>
        )}
      </ScrollView>
    </Sheet>
  );
}
