/**
 * Form pieces for the registration: a field (12px label, the control, an error or hint), text inputs whose border
 * darkens on focus, read-only values, a switch, single and multi choice chips, tags with suggestions, a select and a
 * date picker that open as sheets sliding up from the bottom, document slots (upload / view / replace / remove with
 * the review status), group cards and repeatable entries. Fields register an anchor so the page can scroll to a
 * problem and give it a short highlight.
 */
import { Children, createContext, use, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, TextInput, View, useWindowDimensions, type KeyboardTypeOptions, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fullDay } from '@/lib/format';
import { DOC_LABEL, DOC_TONE, fileSize, lowerFirst, type Doc } from '@/lib/register';
import { EASE, EASE_IN_OUT } from '@/theme/motion';
import { C, F, lift, R, TONE } from '@/theme/tokens';
import { Icon, Pill, Press, T, type IconName } from './ui';

// ───────────────────────────── Anchors (scroll to a field) ─────────────────────────────

export type Anchors = { register: (path: string, node: View | null) => void; flash: string | null };
export const AnchorContext = createContext<Anchors | null>(null);

/** A ref that registers this element under `path`, and whether the page is flashing it right now. */
function useAnchor(path?: string) {
  const a = use(AnchorContext);
  const ref = (node: View | null) => {
    if (path && a) a.register(path, node);
  };
  return { ref, flashing: !!path && a?.flash === path };
}

/** A soft amber wash that fades — "this is the one". */
function Flash({ on, radius = 12 }: { on: boolean; radius?: number }) {
  const o = useSharedValue(0);
  useEffect(() => {
    if (on) o.set(withSequence(withTiming(1, { duration: 180 }), withDelay(700, withTiming(0, { duration: 900, easing: EASE_IN_OUT }))));
  }, [on, o]);
  const s = useAnimatedStyle(() => ({ opacity: o.get() }));
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: -8, right: -8, top: -6, bottom: -6, borderRadius: radius, backgroundColor: 'rgba(242,181,68,0.18)', borderWidth: 1.5, borderColor: 'rgba(212,139,30,0.55)' }, s]} />;
}

// ───────────────────────────── Field shell ─────────────────────────────

export function Field({ label, required, error, hint, path, children, style }: { label?: string; required?: boolean; error?: string; hint?: string; path?: string; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { ref, flashing } = useAnchor(path);
  return (
    <View ref={ref} style={[{ gap: 6 }, style]}>
      <Flash on={flashing} />
      {label && (
        <T style={{ fontFamily: F.medium, fontSize: 12, lineHeight: 16, color: error ? C.danger : C.ink3 }}>
          {label}
          {required ? <T style={{ color: C.danger, fontSize: 12 }}> *</T> : null}
        </T>
      )}
      {children}
      {error ? (
        <View style={{ flexDirection: 'row', gap: 5, alignItems: 'flex-start' }}>
          <Icon name="alert-circle" size={13} color={C.danger} />
          <T style={{ flex: 1, fontFamily: F.medium, fontSize: 12, lineHeight: 16, color: C.danger }}>{error}</T>
        </View>
      ) : hint ? (
        <T style={{ fontSize: 12, lineHeight: 16, color: C.ink4, fontFamily: F.regular }}>{hint}</T>
      ) : null}
    </View>
  );
}

export function ReadValue({ label, value, mono, path, style }: { label: string; value?: string | null; mono?: boolean; path?: string; style?: StyleProp<ViewStyle> }) {
  const { ref, flashing } = useAnchor(path);
  return (
    <View ref={ref} style={[{ gap: 3 }, style]}>
      <Flash on={flashing} />
      <T style={{ fontFamily: F.medium, fontSize: 12, lineHeight: 16, color: C.ink4 }}>{label}</T>
      <T style={{ fontFamily: mono ? F.semibold : F.medium, fontSize: 14.5, lineHeight: 20, color: value ? C.ink : C.ink5, letterSpacing: mono ? 0.3 : 0 }}>{value || '—'}</T>
    </View>
  );
}

// ───────────────────────────── Text ─────────────────────────────

type TextFieldProps = {
  label: string;
  value: string;
  onChange: (v: string) => void;
  path?: string;
  error?: string;
  hint?: string;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  multiline?: boolean;
  rows?: number;
  maxLength?: number;
  keyboardType?: KeyboardTypeOptions;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  mono?: boolean;
  style?: StyleProp<ViewStyle>;
  right?: ReactNode;
};
export function TextField({ label, value, onChange, path, error, hint, required, disabled, placeholder, multiline, rows = 3, maxLength, keyboardType, autoCapitalize, mono, style, right }: TextFieldProps) {
  const [focus, setFocus] = useState(false);
  if (disabled) return <ReadValue label={label} value={value} mono={mono} path={path} style={style} />;
  const minH = multiline ? 22 * rows + 22 : 48;
  return (
    <Field label={label} required={required} error={error} hint={hint ?? (multiline && maxLength && focus ? `${value.length} / ${maxLength}` : undefined)} path={path} style={style}>
      <View style={{ flexDirection: 'row', alignItems: multiline ? 'flex-start' : 'center', minHeight: minH, borderRadius: 12, backgroundColor: C.surface, borderWidth: 1.5, borderColor: error ? C.danger : focus ? C.ink : C.line }}>
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={C.ink5}
          multiline={multiline}
          maxLength={maxLength}
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize ?? (keyboardType === 'email-address' || keyboardType === 'url' ? 'none' : 'sentences')}
          autoCorrect={!mono && keyboardType !== 'email-address' && keyboardType !== 'url'}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          textAlignVertical={multiline ? 'top' : 'center'}
          style={{ flex: 1, minHeight: minH, paddingHorizontal: 14, paddingVertical: multiline ? 12 : 0, fontFamily: mono ? F.semibold : F.medium, fontSize: 15, lineHeight: multiline ? 22 : undefined, color: C.ink, letterSpacing: mono ? 0.4 : 0 }}
        />
        {right}
      </View>
    </Field>
  );
}

// ───────────────────────────── Switch ─────────────────────────────

export function Toggle({ value, onChange, disabled, label }: { value: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  const p = useSharedValue(value ? 1 : 0);
  useEffect(() => {
    p.set(withTiming(value ? 1 : 0, { duration: 260, easing: EASE }));
  }, [value, p]);
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: 2 + p.get() * 18 }] }));
  const track = useAnimatedStyle(() => ({ backgroundColor: p.get() > 0.5 ? C.accent : C.card }));
  return (
    <Pressable accessibilityRole="switch" accessibilityState={{ checked: value, disabled }} accessibilityLabel={label} disabled={disabled} onPress={() => onChange(!value)} hitSlop={8} style={{ opacity: disabled ? 0.5 : 1 }}>
      <Animated.View style={[{ width: 44, height: 26, borderRadius: 13, justifyContent: 'center' }, track]}>
        <Animated.View style={[{ width: 22, height: 22, borderRadius: 11, backgroundColor: C.white }, lift(1), knob]} />
      </Animated.View>
    </Pressable>
  );
}

// ───────────────────────────── Chips ─────────────────────────────

function Chip({ label, on, onPress, icon }: { label: string; on: boolean; onPress?: () => void; icon?: IconName }) {
  return (
    <Press haptic="select" scaleTo={0.95} onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, height: 34, borderRadius: 17, backgroundColor: on ? C.accentWash : C.surface, borderWidth: 1.5, borderColor: on ? C.accent : C.line }}>
      {on ? <Icon name="checkmark" size={14} color={C.accent} /> : icon ? <Icon name={icon} size={14} color={C.ink4} /> : null}
      <T style={{ fontFamily: F.medium, fontSize: 13, color: on ? C.accentInk : C.ink2 }}>{label}</T>
    </Press>
  );
}

export function Choice<V extends string>({ label, value, options, onChange, disabled, path }: { label: string; value: V | ''; options: { value: V; label: string }[]; onChange: (v: V | '') => void; disabled?: boolean; path?: string }) {
  if (disabled) return <ReadValue label={label} value={options.find((o) => o.value === value)?.label} path={path} />;
  return (
    <Field label={label} path={path}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {options.map((o) => <Chip key={o.value} label={o.label} on={o.value === value} onPress={() => onChange(o.value === value ? '' : o.value)} />)}
      </View>
    </Field>
  );
}

export function ChipSet({ label, value, options, onChange, disabled, path, hint }: { label: string; value: string[]; options: string[]; onChange: (v: string[]) => void; disabled?: boolean; path?: string; hint?: string }) {
  if (disabled) return <ReadValue label={label} value={value.join(', ')} path={path} />;
  return (
    <Field label={label} path={path} hint={value.length ? `${value.length} chosen` : (hint ?? 'Tap the ones that describe you')}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {options.map((o) => {
          const on = value.includes(o);
          return <Chip key={o} label={o} on={on} onPress={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])} />;
        })}
      </View>
    </Field>
  );
}

/** Tags you type (Enter / Add), each removable, plus one-tap suggestions. */
export function TagField({ label, value, onChange, suggestions = [], placeholder, disabled, path, max = 40 }: { label: string; value: string[]; onChange: (v: string[]) => void; suggestions?: string[]; placeholder?: string; disabled?: boolean; path?: string; max?: number }) {
  const [text, setText] = useState('');
  const [focus, setFocus] = useState(false);
  if (disabled) return <ReadValue label={label} value={value.join(', ')} path={path} />;
  const add = (raw: string) => {
    const parts = raw.split(',').map((x) => x.trim()).filter(Boolean);
    const next = [...value];
    for (const x of parts) if (!next.some((y) => y.toLowerCase() === x.toLowerCase()) && next.length < max) next.push(x.slice(0, 60));
    onChange(next);
    setText('');
  };
  const left = suggestions.filter((s) => !value.some((v) => v.toLowerCase() === s.toLowerCase()));
  return (
    <Field label={label} path={path}>
      {value.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {value.map((t) => (
            <View key={t} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 11, paddingRight: 4, height: 32, borderRadius: 16, backgroundColor: C.ink }}>
              <T style={{ fontFamily: F.medium, fontSize: 13, color: C.white }}>{t}</T>
              <Press haptic="select" scaleTo={0.9} onPress={() => onChange(value.filter((x) => x !== t))} accessibilityLabel={`Remove ${t}`} style={{ width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="close" size={14} color="rgba(255,255,255,0.8)" />
              </Press>
            </View>
          ))}
        </View>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', height: 46, borderRadius: 12, backgroundColor: C.surface, borderWidth: 1.5, borderColor: focus ? C.ink : C.line, paddingLeft: 14, paddingRight: 5 }}>
        <TextInput
          value={text}
          onChangeText={(t) => (t.endsWith(',') ? add(t) : setText(t))}
          onSubmitEditing={() => text.trim() && add(text)}
          submitBehavior="submit"
          placeholder={placeholder ?? 'Type and press add'}
          placeholderTextColor={C.ink5}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          returnKeyType="done"
          style={{ flex: 1, height: '100%', fontFamily: F.medium, fontSize: 15, color: C.ink }}
        />
        <Press haptic="select" onPress={() => text.trim() && add(text)} disabled={!text.trim()} style={{ paddingHorizontal: 12, height: 34, borderRadius: 9, backgroundColor: text.trim() ? C.ink : C.shell, justifyContent: 'center' }}>
          <T style={{ fontFamily: F.semibold, fontSize: 13, color: text.trim() ? C.white : C.ink4 }}>Add</T>
        </Press>
      </View>
      {left.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {left.slice(0, 10).map((s) => <Chip key={s} label={s} on={false} icon="add" onPress={() => add(s)} />)}
        </View>
      )}
    </Field>
  );
}

// ───────────────────────────── Sheets: select + date ─────────────────────────────

/** A bottom sheet: the page dims, the panel slides up; closing slides it back down first. */
export function Sheet({ open, onClose, title, children, height }: { open: boolean; onClose: () => void; title: string; children: ReactNode; height?: number }) {
  const inset = useSafeAreaInsets();
  const [shown, setShown] = useState(open);
  const p = useSharedValue(0);
  if (open && !shown) setShown(true);
  useEffect(() => {
    if (open) p.set(withTiming(1, { duration: 380, easing: EASE }));
    else if (shown) {
      p.set(withTiming(0, { duration: 260, easing: EASE_IN_OUT }));
      const t = setTimeout(() => setShown(false), 270);
      return () => clearTimeout(t);
    }
  }, [open, shown, p]);
  const dim = useAnimatedStyle(() => ({ opacity: p.get() }));
  const panel = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - p.get()) * 420 }] }));
  if (!shown) return null;
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <Animated.View style={[{ flex: 1, backgroundColor: 'rgba(16,12,10,0.45)' }, dim]}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close" />
      </Animated.View>
      <Animated.View style={[{ position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '86%', height, backgroundColor: C.bg, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingBottom: inset.bottom + 12 }, lift(3), panel]}>
        <View style={{ alignItems: 'center', paddingTop: 8 }}>
          <View style={{ width: 38, height: 4, borderRadius: 2, backgroundColor: C.card }} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 10, paddingBottom: 6 }}>
          <T v="heading">{title}</T>
          <Press haptic="select" onPress={onClose} accessibilityLabel="Close" style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: C.shell, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="close" size={18} color={C.ink2} />
          </Press>
        </View>
        {children}
      </Animated.View>
    </Modal>
  );
}

/** A box that shows the current value and opens a sheet; the clear button sits beside it (never inside it). */
function PickerBox({ text, placeholder, onPress, icon, error, onClear }: { text?: string; placeholder: string; onPress: () => void; icon: IconName; error?: boolean; onClear?: () => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', height: 48, borderRadius: 12, backgroundColor: C.surface, borderWidth: 1.5, borderColor: error ? C.danger : C.line }}>
      <Press haptic="select" scaleTo={0.99} onPress={onPress} style={{ flex: 1, height: '100%', flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 14, paddingRight: text && onClear ? 4 : 12 }}>
        <T numberOfLines={1} style={{ flex: 1, fontFamily: F.medium, fontSize: 15, color: text ? C.ink : C.ink5 }}>{text || placeholder}</T>
        {!(text && onClear) && <Icon name={icon} size={18} color={C.ink4} />}
      </Press>
      {text && onClear ? (
        <Press haptic="select" onPress={onClear} accessibilityLabel="Clear" style={{ height: '100%', paddingHorizontal: 10, justifyContent: 'center' }}>
          <Icon name="close-circle" size={18} color={C.ink5} />
        </Press>
      ) : null}
    </View>
  );
}

export function SelectField({ label, value, options, onChange, placeholder = 'Choose', disabled, path, error }: { label: string; value: string; options: string[]; onChange: (v: string) => void; placeholder?: string; disabled?: boolean; path?: string; error?: string }) {
  const [open, setOpen] = useState(false);
  if (disabled) return <ReadValue label={label} value={value} path={path} />;
  return (
    <Field label={label} path={path} error={error}>
      <PickerBox text={value} placeholder={placeholder} icon="chevron-down" onPress={() => setOpen(true)} error={!!error} onClear={() => onChange('')} />
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 8, gap: 4 }}>
          {options.map((o) => {
            const on = o === value;
            return (
              <Press
                key={o}
                haptic="select"
                scaleTo={0.99}
                onPress={() => {
                  onChange(o);
                  setOpen(false);
                }}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 50, paddingHorizontal: 14, borderRadius: 12, backgroundColor: on ? C.accentWash : 'transparent' }}
              >
                <T style={{ fontFamily: on ? F.semibold : F.medium, fontSize: 15, color: on ? C.accentInk : C.ink }}>{o}</T>
                {on && <Icon name="checkmark" size={18} color={C.accent} />}
              </Press>
            );
          })}
        </ScrollView>
      </Sheet>
    </Field>
  );
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** A date as YYYY-MM-DD, picked from a calendar sheet (tap the month title to jump years). */
export function DateField({ label, value, onChange, disabled, path, error, required, initialYear }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean; path?: string; error?: string; required?: boolean; initialYear?: number }) {
  const [open, setOpen] = useState(false);
  if (disabled) return <ReadValue label={label} value={value ? fullDay(value) : ''} path={path} />;
  return (
    <Field label={label} path={path} error={error} required={required}>
      <PickerBox text={value ? fullDay(value) : ''} placeholder="Choose a date" icon="calendar-outline" onPress={() => setOpen(true)} error={!!error} onClear={() => onChange('')} />
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        {open && (
          <Calendar
            value={value}
            initialYear={initialYear}
            onPick={(v) => {
              onChange(v);
              setOpen(false);
            }}
          />
        )}
      </Sheet>
    </Field>
  );
}

function Calendar({ value, onPick, initialYear }: { value: string; onPick: (v: string) => void; initialYear?: number }) {
  const { width } = useWindowDimensions();
  const now = new Date();
  const start = value ? new Date(`${value}T00:00:00`) : new Date(initialYear ?? now.getFullYear(), now.getMonth(), 1);
  const [y, setY] = useState(start.getFullYear());
  const [m, setM] = useState(start.getMonth());
  const [years, setYears] = useState(false);
  const cell = Math.floor((Math.min(width, 440) - 40) / 7);
  const first = new Date(y, m, 1).getDay();
  const days = new Date(y, m + 1, 0).getDate();
  const today = iso(now.getFullYear(), now.getMonth(), now.getDate());
  const move = (d: number) => {
    const n = new Date(y, m + d, 1);
    setY(n.getFullYear());
    setM(n.getMonth());
  };
  const yearList = Array.from({ length: now.getFullYear() + 6 - 1980 }, (_, i) => 1980 + i).reverse();
  return (
    <View style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <Press haptic="select" onPress={() => setYears((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6 }}>
          <T v="heading">{MONTHS[m]} {y}</T>
          <Icon name={years ? 'chevron-up' : 'chevron-down'} size={16} color={C.ink3} />
        </Press>
        {!years && (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {[-1, 1].map((d) => (
              <Press key={d} haptic="select" onPress={() => move(d)} accessibilityLabel={d < 0 ? 'Previous month' : 'Next month'} style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={d < 0 ? 'chevron-back' : 'chevron-forward'} size={18} color={C.ink2} />
              </Press>
            ))}
          </View>
        )}
      </View>
      {years ? (
        <ScrollView style={{ maxHeight: cell * 6 + 30 }} contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {yearList.map((yy) => (
            <Press
              key={yy}
              haptic="select"
              onPress={() => {
                setY(yy);
                setYears(false);
              }}
              style={{ width: (Math.min(width, 440) - 40 - 24) / 4, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: yy === y ? C.ink : C.surface, borderWidth: 1, borderColor: yy === y ? C.ink : C.line }}
            >
              <T style={{ fontFamily: F.semibold, fontSize: 14, color: yy === y ? C.white : C.ink }}>{yy}</T>
            </Press>
          ))}
        </ScrollView>
      ) : (
        <>
          <View style={{ flexDirection: 'row' }}>
            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
              <T key={i} style={{ width: cell, textAlign: 'center', fontFamily: F.medium, fontSize: 12, color: C.ink4, paddingBottom: 6 }}>{d}</T>
            ))}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {Array.from({ length: first }, (_, i) => <View key={`b${i}`} style={{ width: cell, height: cell }} />)}
            {Array.from({ length: days }, (_, i) => {
              const v = iso(y, m, i + 1);
              const on = v === value;
              const isToday = v === today;
              return (
                <Pressable key={v} onPress={() => onPick(v)} style={{ width: cell, height: cell, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel={fullDay(v)}>
                  <View style={{ width: cell - 8, height: cell - 8, borderRadius: (cell - 8) / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? C.ink : 'transparent', borderWidth: isToday && !on ? 1.5 : 0, borderColor: C.card }}>
                    <T style={{ fontFamily: on ? F.bold : F.medium, fontSize: 15, color: on ? C.white : C.ink }}>{i + 1}</T>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </>
      )}
    </View>
  );
}

// ───────────────────────────── Documents ─────────────────────────────

/** One document slot: the file with its review status, or an upload box. */
export function FileSlot({ label, doc, hint, busy, disabled, onUpload, onView, onRemove, path, big }: { label: string; doc?: Doc; hint: string; busy?: boolean; disabled?: boolean; onUpload: () => void; onView: (d: Doc) => void; onRemove: (d: Doc) => void; path?: string; big?: boolean }) {
  const { ref, flashing } = useAnchor(path);
  if (busy)
    return (
      <View ref={ref} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, paddingHorizontal: 14, borderRadius: 12, backgroundColor: C.accentWash, borderWidth: 1.5, borderColor: '#C9E0D9' }}>
        <ActivityIndicator color={C.accent} />
        <T v="label" style={{ color: C.accentInk }}>Uploading…</T>
      </View>
    );
  if (!doc)
    return (
      <View ref={ref}>
        <Flash on={flashing} />
        {disabled ? (
          <View style={{ gap: 3 }}>
            <T style={{ fontFamily: F.medium, fontSize: 12, color: C.ink4 }}>{label}</T>
            <T style={{ fontFamily: F.medium, fontSize: 14.5, color: C.ink5 }}>Not uploaded</T>
          </View>
        ) : (
          <Press haptic="light" scaleTo={0.985} onPress={onUpload} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: big ? 76 : 58, paddingHorizontal: 14, borderRadius: 14, backgroundColor: C.subtle, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#CFCBC3' }}>
            <View style={{ width: 36, height: 36, borderRadius: 11, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="cloud-upload-outline" size={18} color={C.ink2} />
            </View>
            <View style={{ flex: 1, gap: 1 }}>
              <T v="strong" style={{ fontSize: 14 }}>Upload {lowerFirst(label)}</T>
              <T style={{ fontSize: 12, color: C.ink4, fontFamily: F.regular }}>{hint}</T>
            </View>
          </Press>
        )}
      </View>
    );
  const t = TONE[DOC_TONE[doc.status]];
  const isPdf = doc.contentType === 'application/pdf';
  return (
    <View ref={ref} style={{ borderRadius: 14, backgroundColor: C.surface, borderWidth: 1, borderColor: doc.status === 'REJECTED' ? '#F1C9C3' : C.line, padding: 12, gap: 10 }}>
      <Flash on={flashing} radius={14} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 38, height: 38, borderRadius: 11, backgroundColor: isPdf ? C.dangerWash : C.accentWash, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={isPdf ? 'document-text' : 'image'} size={18} color={isPdf ? C.danger : C.accent} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <T style={{ fontFamily: F.medium, fontSize: 12, color: C.ink4 }}>{label}</T>
          <T v="strong" numberOfLines={1} style={{ fontSize: 14 }}>{doc.name}</T>
          <T style={{ fontSize: 12, color: C.ink4, fontFamily: F.regular }}>{fileSize(doc.size)} · {fullDay(doc.uploadedAt)}</T>
        </View>
        <Pill tone={DOC_TONE[doc.status]} label={DOC_LABEL[doc.status]} />
      </View>
      {doc.status === 'REJECTED' && !!doc.remarks && (
        <View style={{ flexDirection: 'row', gap: 6, padding: 10, borderRadius: 10, backgroundColor: t.bg }}>
          <Icon name="chatbubble-ellipses-outline" size={14} color={t.fg} />
          <T style={{ flex: 1, fontSize: 12.5, lineHeight: 17, color: t.fg, fontFamily: F.medium }}>{doc.remarks}</T>
        </View>
      )}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <SmallButton icon="eye-outline" label="View" onPress={() => onView(doc)} />
        {!disabled && <SmallButton icon="swap-horizontal" label="Replace" onPress={onUpload} />}
        {!disabled && <SmallButton icon="trash-outline" label="Remove" danger onPress={() => onRemove(doc)} />}
      </View>
    </View>
  );
}

export function SmallButton({ icon, label, onPress, danger, style }: { icon: IconName; label: string; onPress: () => void; danger?: boolean; style?: StyleProp<ViewStyle> }) {
  return (
    <Press haptic="select" scaleTo={0.96} onPress={onPress} style={[{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, height: 32, borderRadius: 9, backgroundColor: danger ? C.dangerWash : C.shell }, style]}>
      <Icon name={icon} size={14} color={danger ? C.danger : C.ink2} />
      <T style={{ fontFamily: F.semibold, fontSize: 12.5, color: danger ? C.danger : C.ink2 }}>{label}</T>
    </Press>
  );
}

// ───────────────────────────── Layout ─────────────────────────────

/** A group card inside a section: a heading (and something on its right), then its fields. */
export function Group({ title, sub, right, children, path, off }: { title: string; sub?: string; right?: ReactNode; children?: ReactNode; path?: string; off?: boolean }) {
  const { ref, flashing } = useAnchor(path);
  return (
    <View ref={ref} style={[{ backgroundColor: C.surface, borderRadius: R.lg, borderWidth: 1, borderColor: C.line, padding: 16, gap: 16 }, lift(1)]}>
      <Flash on={flashing} radius={R.lg} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <T v="heading" style={{ fontSize: 15.5, color: off ? C.ink4 : C.ink }}>{title}</T>
          {sub && <T style={{ fontSize: 12, color: C.ink4, fontFamily: F.regular }}>{sub}</T>}
        </View>
        {right}
      </View>
      {!off && children}
    </View>
  );
}

/** Two fields side by side. */
export function Pair({ children }: { children: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      {Children.toArray(children).map((c, i) => (
        <View key={i} style={{ flex: 1 }}>{c}</View>
      ))}
    </View>
  );
}

/** One record in a list (an internship, a project…): a numbered heading with remove, then its fields. */
export function Entry({ no, title, sub, onRemove, disabled, children, path }: { no: number; title: string; sub?: string; onRemove?: () => void; disabled?: boolean; children: ReactNode; path?: string }) {
  const { ref, flashing } = useAnchor(path);
  return (
    <View ref={ref} style={{ gap: 14, paddingTop: 14, borderTopWidth: 1, borderTopColor: C.line }}>
      <Flash on={flashing} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ width: 26, height: 26, borderRadius: 8, backgroundColor: C.shell, alignItems: 'center', justifyContent: 'center' }}>
          <T style={{ fontFamily: F.semibold, fontSize: 12.5, color: C.ink2 }}>{no}</T>
        </View>
        <View style={{ flex: 1 }}>
          <T v="strong" numberOfLines={1}>{title}</T>
          {sub && <T style={{ fontSize: 12, color: C.ink4, fontFamily: F.regular }} numberOfLines={1}>{sub}</T>}
        </View>
        {!disabled && onRemove && (
          <Press haptic="select" onPress={onRemove} accessibilityLabel={`Remove ${title}`} style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: C.dangerWash, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="trash-outline" size={16} color={C.danger} />
          </Press>
        )}
      </View>
      {children}
    </View>
  );
}

/** "+ Add …" under a list. */
export function AddRow({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Press haptic="light" scaleTo={0.985} onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 46, borderRadius: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#CFCBC3', backgroundColor: C.subtle }}>
      <Icon name="add" size={18} color={C.ink2} />
      <T style={{ fontFamily: F.semibold, fontSize: 14, color: C.ink2 }}>{label}</T>
    </Press>
  );
}

/** Wraps a button that has unsaved changes behind it: an amber ring breathes around it until it's pressed. */
export function SaveDue({ on, children, style }: { on: boolean; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const p = useSharedValue(0);
  useEffect(() => {
    if (on) p.set(withRepeat(withSequence(withTiming(1, { duration: 900, easing: EASE_IN_OUT }), withTiming(0.25, { duration: 900, easing: EASE_IN_OUT })), -1, false));
    else p.set(withTiming(0, { duration: 250 }));
  }, [on, p]);
  const ring = useAnimatedStyle(() => ({ opacity: p.get(), transform: [{ scale: 1 + p.get() * 0.03 }] }));
  return (
    <View style={style}>
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: -4, right: -4, top: -4, bottom: -4, borderRadius: R.md + 4, borderWidth: 2.5, borderColor: '#E0A33A', backgroundColor: 'rgba(242,181,68,0.12)' }, ring]} />
      {children}
    </View>
  );
}
