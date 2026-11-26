/**
 * Hall booking on the phone — the shapes the server sends (the same ones the web app uses) and the small helpers the
 * Halls tab needs: seat ranges, FN / AN names, the photo a hall shows until it has its own.
 */
import { fileUrl } from './api';

export type HallSlot = { id: string; startsAt: string; endsAt: string; label: string | null };
export type CellState = 'free' | 'booked' | 'pending' | 'closed' | 'past' | 'later';
export type HallCell = { slotId: string; startsAt: string; endsAt: string; state: CellState; over?: boolean; booking?: { mine: boolean } };
export type DayHall = {
  id: string;
  name: string;
  kind: string;
  building: string | null;
  floor: string | null;
  capacity: number;
  facilities: string[];
  photoUrl: string | null;
  department: { id: string; code: string; name: string } | null;
  approval: 'INSTANT' | 'APPROVAL' | 'RULES';
  instantForYou: boolean;
  active: boolean;
  pauseNote: string | null;
  canBook: boolean;
  closed: string | null;
  cells: HallCell[];
};
export type HallDay = { date: string; slots: HallSlot[]; halls: DayHall[] };
export type HallMe = { book: boolean; approve: boolean };
export type HallDateEntry = { id: string; type: 'HOLIDAY' | 'VACATION' | 'EVENT'; title: string; fromDate: string; toDate: string; note: string | null };
export type HallCheck = { ok: boolean; problem?: string; instant?: boolean; reasons?: string[]; approvers?: string[]; calendar?: HallDateEntry[] };
export type PendingBooking = { id: string; code: string; status: string; title: string; purpose: string | null; attendees: number; dateLabel: string; startsAt: string; endsAt: string; slotCount: number; hall: { name: string; building: string | null }; bookedBy: { name: string; designation: string | null; department: string | null }; approval: { yourTurn: boolean } | null; decisionNote: string | null; decidedBy: string | null };
export type MyBooking = { id: string; code: string; status: string; title: string; attendees: number; dateLabel: string; startsAt: string; endsAt: string; over: boolean; decisionNote: string | null; hall: { name: string; building: string | null } };
export type HallBooking = { id: string; code: string; status: string; title: string; dateLabel: string; startsAt: string; endsAt: string };
type VocabItem = { code: string; label: string; archived: boolean };
export type HallVocab = { facilities: VocabItem[]; types: VocabItem[]; ready: VocabItem[]; equipment: VocabItem[] };

/** What a booking can ask for, when the college hasn't set its own lists. */
export const NEED_DEFAULTS = [
  ['chairs', 'Extra chairs'],
  ['stage', 'Stage setup'],
  ['water', 'Drinking water'],
  ['projector', 'Projector'],
  ['mic', 'Mic'],
  ['sound', 'Sound system'],
  ['lights', 'Stage lights'],
  ['recording', 'Recording'],
] as const;

/** Seats needed, as a range of hall capacity. */
export const SEATS = [
  { label: 'Up to 20', min: 1, max: 20 },
  { label: '20 – 50', min: 20, max: 50 },
  { label: '50 – 100', min: 50, max: 100 },
  { label: '100 – 200', min: 100, max: 200 },
  { label: '200+', min: 200, max: Infinity },
];

const KINDS: Record<string, string> = { SEMINAR: 'Seminar hall', AUDITORIUM: 'Auditorium', LAB: 'Lab', CONFERENCE: 'Conference room', CLASSROOM: 'Classroom', OTHER: 'Hall' };
export const kindName = (k: string, vocab?: HallVocab) => vocab?.types.find((t) => t.code === k)?.label ?? KINDS[k] ?? k;
const FACILITIES: Record<string, string> = { projector: 'Projector', smartboard: 'Smart board', mic: 'Mic', sound: 'Sound system', ac: 'AC', wifi: 'Wi-Fi', stage: 'Stage', podium: 'Podium', recording: 'Recording', video: 'Video call' };
export const facilityName = (c: string, vocab?: HallVocab) => vocab?.facilities.find((f) => f.code === c)?.label ?? FACILITIES[c] ?? c;

/** FN = forenoon (starts before 12), AN = afternoon; a booking across noon is both. */
export const sessionName = (startsAt: string, endsAt: string) => (endsAt <= '12:00' ? 'FN' : startsAt >= '12:00' ? 'AN' : 'FN + AN');

/** Stock photos (Unsplash) a hall shows until its own photo is added — by its kind, and by name when a kind has several. */
const STOCK: Record<string, string[]> = {
  AUDITORIUM: ['1505373877841-8d25f7d46678', '1540575467063-178a50c2df87'],
  SEMINAR: ['1524178232363-1fb2b075b655'],
  LAB: ['1519389950473-47ba0277781c', '1522071820081-009f0129c71c'],
  CONFERENCE: ['1431540015161-0bf868a2d407'],
  CLASSROOM: ['1580582932707-520aed937b7b'],
  OTHER: ['1517457373958-b7bdd4587205'],
};
export function hallPhoto(h: { kind: string; name: string; photoUrl: string | null }, width = 800) {
  if (h.photoUrl) return fileUrl(h.photoUrl);
  const list = STOCK[h.kind] ?? STOCK.OTHER!;
  const n = [...h.name].reduce((a, c) => a + c.charCodeAt(0), 0);
  return `https://images.unsplash.com/photo-${list[n % list.length]}?w=${width}&q=72&auto=format&fit=crop`;
}

export const freeCount = (h: DayHall) => h.cells.filter((c) => c.state === 'free' && !c.over).length;
export const isFree = (c: HallCell) => c.state === 'free' && !c.over;
