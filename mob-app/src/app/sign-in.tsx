/**
 * Sign in. Above the form, a slow slideshow of students — placement-ready, in an interview, holding an offer,
 * together on campus — each photo drifting as it cross-fades, with story-style progress bars and a caption that
 * changes with it. The form sits on a white sheet that rises from the bottom: email and password with labels that
 * float up as you type (the same account as Kalvi on the web). On a test server, "Try the demo student" signs in
 * as the seeded student. A wrong password shakes the sheet and says what to do.
 */
import { Redirect, router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, TextInput, View, useWindowDimensions, type TextInputProps } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Scrim, Slideshow, useCycle, type PhotoName } from '@/components/photo';
import { Button, Icon, Press, T, type IconName } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { useSession } from '@/lib/session';
import { EASE, fade, rise } from '@/theme/motion';
import { C, F, R } from '@/theme/tokens';

const EVERY = 5200;
const SLIDES: { photo: PhotoName; title: string; line: string }[] = [
  { photo: 'blazers', title: 'Get placement-ready.', line: 'Every drive you’re invited to, in one place.' },
  { photo: 'interview', title: 'Walk in prepared.', line: 'Round dates, times and venues the moment they’re set.' },
  { photo: 'certificate', title: 'Celebrate the offer.', line: 'Results reach you here first.' },
  { photo: 'bench', title: 'Every step, together.', line: 'From registration to your first job.' },
];

export default function SignIn() {
  const { me, signIn, signInDemo, demoAvailable } = useSession();
  const { width, height } = useWindowDimensions();
  const inset = useSafeAreaInsets();
  const slide = useCycle(SLIDES.length, EVERY);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState<'form' | 'demo' | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The photo fills the space above the sheet (measured), so the people in it are never hidden behind the form.
  const [sheetH, setSheetH] = useState(470);
  const photoH = Math.max(340, Math.round(height - sheetH + 30));
  const passwordRef = useRef<TextInput>(null);
  const shake = useSharedValue(0);
  const shaking = useAnimatedStyle(() => ({ transform: [{ translateX: shake.get() }] }));
  if (me) return <Redirect href="/" />;

  const fail = (e: unknown) => {
    const msg =
      e instanceof ApiError
        ? e.status === 401 || e.code === 'INVALID_EMAIL_OR_PASSWORD'
          ? 'That email and password don’t match. Try again.'
          : e.status === 429
            ? 'Too many tries — wait a minute and try again.'
            : e.message
        : 'Something went wrong. Try again.';
    setError(msg);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    shake.set(withSequence(withTiming(-9, { duration: 60 }), withTiming(8, { duration: 80 }), withTiming(-5, { duration: 70 }), withTiming(0, { duration: 90, easing: EASE })));
  };
  const run = async (kind: 'form' | 'demo', go: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try {
      await go();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace('/');
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };
  const submit = () => {
    if (!email.trim() || !password) return fail(new ApiError(422, 'EMPTY', 'Enter your college email and password.'));
    void run('form', () => signIn(email, password));
  };
  const s = SLIDES[slide]!;

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      {/* The slideshow fills the space above the sheet. */}
      <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: photoH }}>
        <Slideshow names={SLIDES.map((x) => x.photo)} index={slide} width={width} height={photoH} every={EVERY} />
        <Scrim from="rgba(16,12,10,0.45)" to="rgba(16,12,10,0)" start={0} style={{ height: 160, bottom: undefined }} />
        <Scrim to="rgba(16,12,10,0.88)" start={0.45} />
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }} bounces={false} showsVerticalScrollIndicator={false}>
          <View style={{ height: photoH - 30, justifyContent: 'space-between' }}>
          {/* Brand + story bars */}
          <Animated.View entering={fade(100)} style={{ paddingTop: inset.top + 12, paddingHorizontal: 20, gap: 14 }}>
            <View style={{ flexDirection: 'row', gap: 5 }}>
              {SLIDES.map((x, k) => <StoryBar key={x.photo} state={k < slide ? 'done' : k === slide ? 'now' : 'later'} duration={EVERY} />)}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
              <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: C.placement, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="briefcase" size={16} color={C.white} />
              </View>
              <T v="strong" style={{ color: C.white, fontSize: 16 }}>Kalvi Placement</T>
            </View>
          </Animated.View>

          {/* Caption — changes with the photo */}
          <View style={{ paddingHorizontal: 22, paddingBottom: 26 }}>
            <Animated.View key={slide} entering={rise(0, 120, 18)} style={{ gap: 6 }}>
              <T style={{ color: C.white, fontFamily: F.bold, fontSize: 32, lineHeight: 37, letterSpacing: -0.8 }}>{s.title}</T>
              <T v="body" style={{ color: 'rgba(255,255,255,0.85)', fontSize: 15, lineHeight: 21 }}>{s.line}</T>
            </Animated.View>
          </View>
          </View>

          {/* The sheet */}
          <Animated.View entering={rise(0, 260, 60)} onLayout={(e) => setSheetH(Math.round(e.nativeEvent.layout.height))}>
            <Animated.View style={[{ backgroundColor: C.bg, borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingHorizontal: 20, paddingTop: 22, paddingBottom: inset.bottom + 20, gap: 12 }, shaking]}>
              <View style={{ gap: 3, marginBottom: 4 }}>
                <T v="title">Sign in</T>
                <T v="small">Use the account your placement cell set up for you.</T>
              </View>
              <FloatField icon="mail-outline" label="College email" value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" textContentType="emailAddress" returnKeyType="next" onSubmitEditing={() => passwordRef.current?.focus()} />
              <FloatField
                ref={passwordRef}
                icon="lock-closed-outline"
                label="Password"
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!show}
                autoComplete="password"
                textContentType="password"
                returnKeyType="go"
                onSubmitEditing={submit}
                right={
                  <Press haptic="select" onPress={() => setShow((v) => !v)} style={{ padding: 8 }} accessibilityLabel={show ? 'Hide password' : 'Show password'}>
                    <Icon name={show ? 'eye-off-outline' : 'eye-outline'} size={19} color={C.ink4} />
                  </Press>
                }
              />
              {error && (
                <Animated.View entering={rise(0, 0, 6)} style={{ flexDirection: 'row', gap: 8, padding: 12, borderRadius: R.md, backgroundColor: C.dangerWash }}>
                  <Icon name="alert-circle" size={18} color={C.danger} />
                  <T v="label" style={{ color: C.danger, flex: 1, fontSize: 13 }}>{error}</T>
                </Animated.View>
              )}
              <Button label="Sign in" icon="arrow-forward" onPress={submit} loading={busy === 'form'} disabled={busy === 'demo'} style={{ height: 54, marginTop: 2 }} />
              {demoAvailable && (
                <>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 2 }}>
                    <View style={{ flex: 1, height: 1, backgroundColor: C.line }} />
                    <T v="small">or, on this test server</T>
                    <View style={{ flex: 1, height: 1, backgroundColor: C.line }} />
                  </View>
                  <Button kind="soft" label="Try the demo student" icon="person-outline" onPress={() => void run('demo', signInDemo)} loading={busy === 'demo'} disabled={busy === 'form'} />
                </>
              )}
              <T v="small" style={{ textAlign: 'center', marginTop: 4, color: C.ink4 }}>Forgot your password? Reset it on Kalvi on the web.</T>
            </Animated.View>
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

/** One story bar: full when passed, filling over the slide's time when current, faint when still to come. */
function StoryBar({ state, duration }: { state: 'done' | 'now' | 'later'; duration: number }) {
  const p = useSharedValue(state === 'done' ? 1 : 0);
  useEffect(() => {
    if (state === 'now') {
      p.set(0);
      p.set(withTiming(1, { duration }));
    } else p.set(withTiming(state === 'done' ? 1 : 0, { duration: 250 }));
  }, [state, duration, p]);
  const fill = useAnimatedStyle(() => ({ width: `${p.get() * 100}%` }));
  return (
    <View style={{ flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.28)', overflow: 'hidden' }}>
      <Animated.View style={[{ height: 3, backgroundColor: C.white }, fill]} />
    </View>
  );
}

/** A field whose label sits inside it, then floats up (and shrinks) when focused or filled. */
function FloatField({ icon, label, right, value, ref, ...props }: TextInputProps & { icon: IconName; label: string; right?: React.ReactNode; ref?: React.Ref<TextInput> }) {
  const [focus, setFocus] = useState(false);
  const up = useSharedValue(value ? 1 : 0);
  const ring = useSharedValue(0);
  useEffect(() => {
    up.set(withTiming(focus || !!value ? 1 : 0, { duration: 220, easing: EASE }));
    ring.set(withTiming(focus ? 1 : 0, { duration: 220, easing: EASE }));
  }, [focus, value, up, ring]);
  const labelStyle = useAnimatedStyle(() => ({ transform: [{ translateY: -11 * up.get() }, { scale: 1 - 0.18 * up.get() }] }));
  const box = useAnimatedStyle(() => ({ borderColor: ring.get() > 0.5 ? C.ink : C.line, borderWidth: 1.5 }));
  return (
    <Animated.View style={[{ flexDirection: 'row', alignItems: 'center', gap: 10, height: 60, paddingLeft: 16, paddingRight: right ? 6 : 16, borderRadius: R.md + 2, backgroundColor: C.surface }, box]}>
      <Icon name={icon} size={19} color={focus ? C.ink : C.ink4} />
      <View style={{ flex: 1, height: '100%', justifyContent: 'center' }}>
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, transformOrigin: 'left center' }, labelStyle]}>
          <T style={{ fontFamily: F.medium, fontSize: 15.5, color: focus ? C.ink2 : C.ink4 }}>{label}</T>
        </Animated.View>
        <TextInput
          ref={ref}
          {...props}
          value={value}
          autoCapitalize="none"
          autoCorrect={false}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          style={{ height: '100%', paddingTop: 16, fontFamily: F.medium, fontSize: 15.5, color: C.ink }}
        />
      </View>
      {right}
    </Animated.View>
  );
}
