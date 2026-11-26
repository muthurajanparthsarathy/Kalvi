/**
 * Placement registration on the phone — the same form as Kalvi on the web, one scrolling page in four sections
 * (Basic details · Education · Professional · Certifications & resume) with sticky section chips that follow the
 * scroll and jump on tap. On top: how complete it is, the review status, the window or the changes staff asked for,
 * and "Still to do" / problems that scroll to the field and highlight it.
 *
 * Drafts save by themselves a moment after typing stops (and on Save draft); Submit saves, checks, then asks. After
 * submitting the details are read-only until Edit; changes are saved explicitly (the Save button breathes amber while
 * there are unsaved changes) and send an approved registration back to review, as on the web. Documents upload from
 * the camera, photos or files (PDF, JPG or PNG · max 2 MB; resume PDF only), show their review status, and can be
 * viewed, replaced or removed.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Redirect, router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import Animated, { FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AnchorContext, FileSlot, Pair, ReadValue, SaveDue, Sheet, SmallButton, TextField } from '@/components/form';
import { BasicSection, CertificationsSection, EducationSection, ProfessionalSection, type SectionProps } from '@/components/register/sections';
import { Failed } from '@/components/screen';
import { Button, Card, Icon, Pill, Press, Ring, Skeleton, T, type IconName } from '@/components/ui';
import { api, ApiError, fileUrl } from '@/lib/api';
import { confirmAction } from '@/lib/confirm';
import { useSession } from '@/lib/session';
import { ago, fullDay } from '@/lib/format';
import { clone, lowerFirst, REVIEW_TONE, SECTIONS, type Catalog, type Doc, type Identity, type Issue, type MyProfile, type Profile, type SectionNo } from '@/lib/register';
import { rise } from '@/theme/motion';
import { C, F, lift, R } from '@/theme/tokens';

const HUB = ['hub'];
type Picked = { uri: string; name: string; type: string; size?: number; file?: File };
type PickTarget = { field: string; label: string; resume: boolean };
type Toast = { id: number; text: string; tone: 'ok' | 'error' | 'info' };

const MIME: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };
const mimeOf = (type: string | undefined | null, name: string) => {
  const t = (type ?? '').toLowerCase().replace('image/jpg', 'image/jpeg');
  return t || MIME[name.split('.').pop()?.toLowerCase() ?? ''] || 'application/octet-stream';
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let seq = 0;
/** A fresh id for toasts and a stamp for camera file names. */
const nextId = () => ++seq;
const stamp = () => Date.now().toString(36);

export default function Register() {
  const inset = useSafeAreaInsets();
  const qc = useQueryClient();
  const { me } = useSession();
  const q = useQuery({ queryKey: HUB, queryFn: () => api.get<MyProfile>('/placement/me/profile'), enabled: !!me });
  const d = q.data;
  const [draft, setDraft] = useState<Profile | null>(null);
  const [dirty, setDirty] = useState(false);
  const [editingOn, setEditing] = useState(false);
  const [showIssues, setShowIssues] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [pick, setPick] = useState<PickTarget | null>(null);
  const [active, setActive] = useState<SectionNo>(1);
  const [flash, setFlash] = useState<string | null>(null);
  const [todoOpen, setTodoOpen] = useState(false);
  const [toastMsg, setToast] = useState<Toast | null>(null);
  const version = useRef(0);
  const scroll = useRef<ScrollView>(null);
  const sectionY = useRef<Partial<Record<SectionNo, number>>>({});
  const sectionNode = useRef<Partial<Record<SectionNo, View | null>>>({});
  const anchors = useRef(new Map<string, { node: View; section: SectionNo }>());

  const toast = (text: string, tone: Toast['tone'] = 'ok') => setToast({ id: nextId(), text, tone });
  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toastMsg]);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 1900);
    return () => clearTimeout(t);
  }, [flash]);

  const submitted = d?.registration.state === 'SUBMITTED';
  const changesAsked = d?.registration.reviewStatus === 'CHANGES_REQUIRED';
  const editing = editingOn || changesAsked;
  const disabled = !d?.canEdit || (submitted && !editing);
  const v = draft ?? d?.profile ?? null;

  // ── Saving ──
  const save = useMutation({
    mutationFn: (x: { profile: Profile; step: number; ver: number }) => api.put<MyProfile>('/placement/me/profile', { profile: x.profile, step: x.step }),
    onSuccess: (r, x) => {
      const before = d?.registration.reviewStatus;
      qc.setQueryData(HUB, r);
      if (x.ver === version.current) {
        setDirty(false);
        setDraft(null);
      }
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['placement-me'] });
      if ((before === 'VERIFIED' || before === 'APPROVED') && r.registration.reviewStatus === 'PENDING_VERIFICATION') toast('Saved — your department reviews the changes before you’re back in the drive pool', 'info');
    },
    onError: (e: Error) => toast(e instanceof ApiError ? (e.details?.[0]?.message ?? e.message) : e.message, 'error'),
  });
  const saveNow = () => (draft ? save.mutateAsync({ profile: draft, step: active, ver: version.current }) : Promise.resolve(d));
  // Drafts save by themselves a moment after typing stops. After submitting, changes are saved explicitly.
  const { mutate: saveDraft, isPending: saving } = save;
  useEffect(() => {
    if (!dirty || submitted || !draft || saving) return;
    const t = setTimeout(() => saveDraft({ profile: draft, step: active, ver: version.current }), 1500);
    return () => clearTimeout(t);
  }, [dirty, draft, submitted, saving, saveDraft, active]);

  const set = (fn: (p: Profile) => void) => {
    if (!d) return;
    const next = clone(draft ?? d.profile);
    fn(next);
    setDraft(next);
    version.current++;
    setDirty(true);
  };

  // ── Scrolling to sections and fields ──
  const goSection = (n: SectionNo) => scroll.current?.scrollTo({ y: Math.max(0, (sectionY.current[n] ?? 0) - 58), animated: true });
  const jump = (path: string | null, n: SectionNo) => {
    let hit: { node: View; section: SectionNo; path: string } | null = null;
    for (let p = path ?? ''; p && !hit; p = p.includes('.') ? p.slice(0, p.lastIndexOf('.')) : '') {
      const a = anchors.current.get(p);
      if (a) hit = { ...a, path: p };
    }
    const base = hit && sectionNode.current[hit.section];
    if (!hit || !base) return goSection(n);
    const h = hit;
    h.node.measureLayout(
      base as never,
      (_x, y) => {
        scroll.current?.scrollTo({ y: Math.max(0, (sectionY.current[h.section] ?? 0) + y - 150), animated: true });
        setTimeout(() => setFlash(h.path), 380);
      },
      () => goSection(n),
    );
  };
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y + 170;
    let cur: SectionNo = 1;
    for (const s of SECTIONS) if ((sectionY.current[s.n] ?? Infinity) <= y) cur = s.n;
    if (cur !== active) setActive(cur);
  };
  const anchorsFor = (n: SectionNo) => ({
    flash,
    register: (path: string, node: View | null) => {
      if (node) anchors.current.set(path, { node, section: n });
      else anchors.current.delete(path);
    },
  });

  // ── Documents ──
  const docMap = new Map((d?.documents ?? []).map((x) => [x.field, x]));
  const upload = async (field: string, f: Picked, rule: Catalog['upload']) => {
    if (f.size && f.size > rule.maxMB * 1024 * 1024) return toast(`That file is ${(f.size / 1024 / 1024).toFixed(1)} MB — upload ${rule.label}`, 'error');
    if (!rule.types.includes(f.type)) return toast(`Upload ${rule.label}`, 'error');
    setBusy(field);
    try {
      if (dirty && draft) await save.mutateAsync({ profile: draft, step: active, ver: version.current });
      const fd = new FormData();
      fd.append('field', field);
      if (f.file) fd.append('file', f.file, f.name);
      else fd.append('file', { uri: f.uri, name: f.name, type: f.type } as unknown as Blob);
      qc.setQueryData(HUB, await api.upload<MyProfile>('/placement/me/documents', fd));
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      toast(`${f.name} uploaded`);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Upload failed', 'error');
    } finally {
      setBusy(null);
    }
  };
  const choose = async (how: 'camera' | 'photos' | 'file', t: PickTarget) => {
    if (!d) return;
    setPick(null);
    const rule = t.resume ? d.catalog.resume : d.catalog.upload;
    await wait(Platform.OS === 'ios' ? 380 : 120); // let the sheet finish closing before the system picker opens
    try {
      if (how === 'file') {
        const r = await DocumentPicker.getDocumentAsync({ type: rule.types, copyToCacheDirectory: true, multiple: false });
        if (r.canceled) return;
        const a = r.assets[0]!;
        return upload(t.field, { uri: a.uri, name: a.name, type: mimeOf(a.mimeType, a.name), size: a.size, file: a.file }, rule);
      }
      if (how === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) return toast('Allow camera access in Settings to take a photo', 'error');
      }
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.6 };
      const r = how === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      if (r.canceled) return;
      const a = r.assets[0]!;
      const name = a.fileName || `${t.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${stamp()}.jpg`;
      return upload(t.field, { uri: a.uri, name, type: mimeOf(a.mimeType, name), size: a.fileSize, file: a.file }, rule);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Couldn’t open that', 'error');
    }
  };
  const view = async (doc: Doc) => {
    try {
      const r = await api.get<{ url: string }>(`/placement/documents/${doc.id}`);
      await WebBrowser.openBrowserAsync(fileUrl(r.url));
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Couldn’t open the file', 'error');
    }
  };
  const removeDoc = (doc: Doc) =>
    confirmAction('Remove this file?', `${doc.name} comes off your registration. Staff can still see it in the history.`, 'Remove', async () => {
      try {
        qc.setQueryData(HUB, await api.del<MyProfile>(`/placement/me/documents/${doc.id}`));
        toast('File removed', 'info');
      } catch (e) {
        toast(e instanceof Error ? e.message : 'Couldn’t remove it', 'error');
      }
    }, true);

  // ── Submit / edit ──
  const submit = useMutation({
    mutationFn: () => api.post<MyProfile>('/placement/me/profile/submit'),
    onSuccess: (r) => {
      qc.setQueryData(HUB, r);
      setEditing(false);
      setShowIssues(false);
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['placement-me'] });
      scroll.current?.scrollTo({ y: 0, animated: true });
      toast('Registration submitted — your department checks it next');
    },
    onError: (e: Error) => {
      setShowIssues(true);
      toast(e.message, 'error');
    },
  });
  const stopAt = (issues: Issue[]) => {
    const first = issues[0]!;
    setShowIssues(true);
    jump(first.path, first.step);
    toast(issues.length === 1 ? first.message : `Fix ${issues.length} details first — starting with: ${first.message}`, 'error');
  };
  const trySubmit = async () => {
    const r = dirty ? await saveNow().catch(() => undefined) : d;
    if (!r) return;
    if (!r.identity.alternateEmail) {
      setShowIssues(true);
      jump('identity.alternateEmail', 1);
      return toast('Add your alternate email first — it’s needed to submit', 'error');
    }
    if (r.issues.length) return stopAt(r.issues);
    confirmAction(changesAsked ? 'Resubmit your registration?' : 'Submit your registration?', 'Your department checks your details and documents next. You’re notified at every step.', changesAsked ? 'Resubmit' : 'Submit', () => submit.mutate());
  };
  const finishEditing = async () => {
    const r = dirty ? await saveNow().catch(() => undefined) : d;
    if (!r) return;
    if (r.issues.length) return stopAt(r.issues);
    setEditing(false);
    toast('Changes saved');
  };
  const cancelEditing = () => {
    setDraft(null);
    setDirty(false);
    setShowIssues(false);
    setEditing(false);
  };
  const back = () => {
    const leave = () => (router.canGoBack() ? router.back() : router.replace('/profile'));
    if (!dirty) return leave();
    if (!submitted) return void saveNow().then(leave, leave);
    confirmAction('Discard your changes?', 'You have changes that aren’t saved yet.', 'Discard', leave, true);
  };

  if (!me) return <Redirect href="/sign-in" />;
  if (q.isError) return <Shell inset={inset.top} onBack={back}><Failed message={(q.error as Error).message} onRetry={() => q.refetch()} /></Shell>;
  if (!d || !v)
    return (
      <Shell inset={inset.top} onBack={back}>
        <View style={{ padding: 18, gap: 12 }}><Skeleton h={130} r={20} /><Skeleton h={44} r={14} /><Skeleton h={260} r={20} /><Skeleton h={200} r={20} /></View>
      </Shell>
    );

  const issues = showIssues || !dirty ? d.issues : [];
  const errMap = new Map(issues.map((x) => [x.path, x.message]));
  const err = (path: string) => errMap.get(path);
  const todo = d.completion.items.filter((x) => !x.done);
  const stepLeft = (n: SectionNo) => todo.filter((x) => x.step === n).length + issues.filter((x) => x.step === n).length;
  const saveLine = submitted ? d.registration.reviewLabel : save.isPending ? 'Saving…' : dirty ? 'Unsaved changes' : d.registration.savedAt ? `Saved ${ago(d.registration.savedAt).toLowerCase()}` : 'Not started';
  const slot: SectionProps['slot'] = (field, label, opts) => (
    <FileSlot
      key={field}
      label={label}
      doc={docMap.get(field)}
      hint={(opts?.resume ? d.catalog.resume : d.catalog.upload).label}
      busy={busy === field}
      disabled={disabled}
      onUpload={() => setPick({ field, label, resume: !!opts?.resume })}
      onView={(x) => void view(x)}
      onRemove={removeDoc}
      path={opts?.path ?? `doc.${field}`}
      big={opts?.big}
    />
  );
  const p: SectionProps = {
    v,
    set,
    err,
    disabled,
    identity: d.identity,
    catalog: d.catalog,
    doc: (f) => docMap.get(f),
    slot,
    altEmail: <AltEmail key={d.identity.alternateEmail} identity={d.identity} disabled={!d.canEdit} error={err('identity.alternateEmail')} onSaved={() => void q.refetch()} />,
  };
  const BODY: Record<SectionNo, ReactNode> = { 1: <BasicSection {...p} />, 2: <EducationSection {...p} />, 3: <ProfessionalSection {...p} />, 4: <CertificationsSection {...p} /> };
  const hasBar = d.canEdit;

  return (
    <KeyboardAvoidingView behavior="height" enabled={Platform.OS === 'android'} style={{ flex: 1, backgroundColor: C.bg }}>
      <TopBar inset={inset.top} onBack={back} right={<T style={{ fontFamily: F.medium, fontSize: 12, color: dirty ? '#8A5200' : C.ink4 }}>{saveLine}</T>} />
      <ScrollView ref={scroll} onScroll={onScroll} scrollEventThrottle={32} stickyHeaderIndices={[1]} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: inset.bottom + (hasBar ? 120 : 40) }}>
        {/* 0 · Overview */}
        <Animated.View entering={rise(0, 0, 10)} style={{ padding: 18, paddingBottom: 6, gap: 12 }}>
          <Card style={{ gap: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
              <Ring percent={d.completion.percent} size={76} stroke={8} color={d.completion.percent >= 100 ? C.ok : C.accent} track={C.shell}>
                <T style={{ fontFamily: F.bold, fontSize: 17, color: C.ink }}>{d.completion.percent}%</T>
              </Ring>
              <View style={{ flex: 1, gap: 6 }}>
                <Pill tone={submitted ? REVIEW_TONE[d.registration.reviewStatus] : 'neutral'} label={submitted ? d.registration.reviewLabel : d.registration.state === 'DRAFT' ? 'Draft' : 'Not started'} />
                <T v="strong">{d.completion.done} of {d.completion.total} filled in</T>
                <T v="small">{submitted && d.registration.submittedAt ? `Submitted ${fullDay(d.registration.submittedAt)}` : d.window.label}</T>
              </View>
            </View>
            {!!todo.length && (
              <View style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 12, gap: 8 }}>
                <Press haptic="select" scaleTo={0.99} onPress={() => setTodoOpen((o) => !o)} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <T v="label" style={{ color: C.ink2 }}>Still to do · {todo.length}</T>
                  <Icon name={todoOpen ? 'chevron-up' : 'chevron-down'} size={16} color={C.ink4} />
                </Press>
                {todoOpen &&
                  todo.map((x, i) => (
                    <Animated.View key={x.label} entering={rise(i, 0, 6)}>
                      <Press haptic="select" scaleTo={0.99} onPress={() => jump(null, x.step)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 }}>
                        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: C.warn }} />
                        <T v="body" style={{ flex: 1, fontSize: 13.5 }}>{x.label}</T>
                        <T style={{ fontSize: 12, color: C.ink4, fontFamily: F.medium }}>{SECTIONS[x.step - 1]!.short}</T>
                      </Press>
                    </Animated.View>
                  ))}
              </View>
            )}
          </Card>
          {d.closedReason && <Banner icon="lock-closed-outline" tone="neutral" text={`${d.closedReason} You can still view everything you entered.`} />}
          {changesAsked && d.registration.reviewNote && <Banner icon="chatbubble-ellipses-outline" tone="danger" title="Changes asked for" text={d.registration.reviewNote} />}
          {showIssues && issues.length > 0 && (
            <Animated.View entering={rise(0, 0, 8)} style={{ borderRadius: R.lg, backgroundColor: C.dangerWash, padding: 14, gap: 8 }}>
              <T v="strong" style={{ color: C.danger }}>Fix before submitting · {issues.length}</T>
              {issues.slice(0, 6).map((x) => (
                <Press key={`${x.path}-${x.message}`} haptic="select" scaleTo={0.99} onPress={() => jump(x.path, x.step)} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <Icon name="arrow-forward-circle-outline" size={16} color={C.danger} />
                  <T style={{ flex: 1, fontSize: 13, color: '#8A2016', fontFamily: F.medium }}>{x.message}</T>
                </Press>
              ))}
            </Animated.View>
          )}
        </Animated.View>

        {/* 1 · Sticky section chips */}
        <View style={{ backgroundColor: C.bg, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.line }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 18, gap: 8 }}>
            {SECTIONS.map((s) => {
              const on = s.n === active;
              const left = stepLeft(s.n);
              return (
                <Press key={s.n} haptic="select" scaleTo={0.96} onPress={() => goSection(s.n)} style={{ flexDirection: 'row', alignItems: 'center', gap: 7, paddingLeft: 6, paddingRight: 13, height: 36, borderRadius: 18, backgroundColor: on ? C.ink : C.surface, borderWidth: 1, borderColor: on ? C.ink : C.line }}>
                  <View style={{ width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? 'rgba(255,255,255,0.16)' : left ? C.shell : C.okWash }}>
                    {left ? <T style={{ fontFamily: F.bold, fontSize: 12, color: on ? C.white : C.ink2 }}>{s.n}</T> : <Icon name="checkmark" size={14} color={on ? C.white : C.ok} />}
                  </View>
                  <T style={{ fontFamily: F.semibold, fontSize: 13, color: on ? C.white : C.ink2 }}>{s.short}</T>
                </Press>
              );
            })}
          </ScrollView>
        </View>

        {/* 2–5 · The four sections */}
        {SECTIONS.map((s) => (
          <View
            key={s.n}
            ref={(node) => {
              sectionNode.current[s.n] = node;
            }}
            onLayout={(e) => {
              sectionY.current[s.n] = e.nativeEvent.layout.y;
            }}
            style={{ paddingHorizontal: 18, paddingTop: 22, gap: 14 }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ width: 30, height: 30, borderRadius: 10, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' }}>
                <T style={{ fontFamily: F.bold, fontSize: 14, color: C.white }}>{s.n}</T>
              </View>
              <T v="title" style={{ fontSize: 20 }}>{s.title}</T>
            </View>
            <AnchorContext value={anchorsFor(s.n)}>{BODY[s.n]}</AnchorContext>
          </View>
        ))}
      </ScrollView>

      {/* Actions */}
      {hasBar && (
        <Animated.View entering={rise(0, 250, 24)} style={[{ position: 'absolute', left: 12, right: 12, bottom: inset.bottom + 10, flexDirection: 'row', gap: 10, padding: 10, borderRadius: 22, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line }, lift(3)]}>
          {!submitted ? (
            <>
              <SaveDue on={dirty} style={{ flex: 1 }}>
                <Button kind="soft" label={save.isPending ? 'Saving…' : 'Save draft'} onPress={() => void saveNow().then((r) => r && toast('Draft saved'))} disabled={!dirty || save.isPending} />
              </SaveDue>
              <Button label="Submit" icon="checkmark" onPress={() => void trySubmit()} loading={submit.isPending} style={{ flex: 1.3 }} />
            </>
          ) : !editing ? (
            <Button label="Edit registration" icon="create-outline" onPress={() => setEditing(true)} style={{ flex: 1 }} />
          ) : changesAsked ? (
            <>
              <SaveDue on={dirty} style={{ flex: 1 }}>
                <Button kind="soft" label="Save" onPress={() => void saveNow().then((r) => r && toast('Changes saved'))} disabled={!dirty || save.isPending} />
              </SaveDue>
              <Button label="Resubmit" icon="checkmark" onPress={() => void trySubmit()} loading={submit.isPending} style={{ flex: 1.3 }} />
            </>
          ) : (
            <>
              <Button kind="soft" label="Cancel" onPress={cancelEditing} style={{ flex: 1 }} />
              <SaveDue on={dirty} style={{ flex: 1.3 }}>
                <Button label="Save changes" icon="checkmark" onPress={() => void finishEditing()} loading={save.isPending} />
              </SaveDue>
            </>
          )}
        </Animated.View>
      )}

      {/* Upload from… */}
      <Sheet open={!!pick} onClose={() => setPick(null)} title={pick ? `Upload ${lowerFirst(pick.label)}` : ''}>
        {pick && (
          <View style={{ paddingHorizontal: 14, paddingBottom: 6, gap: 6 }}>
            {!pick.resume && Platform.OS !== 'web' && <PickOption icon="camera-outline" title="Take a photo" sub="Photograph the document flat, in good light" onPress={() => void choose('camera', pick)} />}
            {!pick.resume && <PickOption icon="images-outline" title="Choose from photos" sub="JPG or PNG" onPress={() => void choose('photos', pick)} />}
            <PickOption icon="document-attach-outline" title={pick.resume ? 'Choose your resume' : 'Choose a file'} sub={(pick.resume ? d.catalog.resume : d.catalog.upload).label} onPress={() => void choose('file', pick)} />
          </View>
        )}
      </Sheet>

      {toastMsg && (
        <Animated.View key={toastMsg.id} entering={rise(0, 0, -12)} exiting={FadeOut.duration(220)} pointerEvents="none" style={{ position: 'absolute', left: 16, right: 16, top: inset.top + 62, alignItems: 'center' }}>
          <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 14, backgroundColor: toastMsg.tone === 'error' ? C.danger : C.ink, maxWidth: 460 }, lift(3)]}>
            <Icon name={toastMsg.tone === 'error' ? 'alert-circle' : toastMsg.tone === 'info' ? 'information-circle' : 'checkmark-circle'} size={18} color={C.white} />
            <T style={{ flexShrink: 1, color: C.white, fontFamily: F.medium, fontSize: 13.5, lineHeight: 18 }}>{toastMsg.text}</T>
          </View>
        </Animated.View>
      )}
    </KeyboardAvoidingView>
  );
}

function TopBar({ inset, onBack, right }: { inset: number; onBack: () => void; right?: ReactNode }) {
  return (
    <View style={{ paddingTop: inset, backgroundColor: C.bg }}>
      <View style={{ height: 54, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12 }}>
        <Press onPress={onBack} accessibilityLabel="Back" style={[{ width: 40, height: 40, borderRadius: 20, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' }]}>
          <Icon name="chevron-back" size={22} color={C.ink} />
        </Press>
        <T v="heading" style={{ flex: 1 }}>Placement registration</T>
        {right}
      </View>
    </View>
  );
}
function Shell({ inset, onBack, children }: { inset: number; onBack: () => void; children: ReactNode }) {
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <TopBar inset={inset} onBack={onBack} />
      {children}
    </View>
  );
}

function Banner({ icon, tone, title, text }: { icon: IconName; tone: 'neutral' | 'danger'; title?: string; text: string }) {
  const danger = tone === 'danger';
  return (
    <View style={{ flexDirection: 'row', gap: 10, padding: 14, borderRadius: R.lg, backgroundColor: danger ? C.dangerWash : C.shell }}>
      <Icon name={icon} size={18} color={danger ? C.danger : C.ink3} />
      <View style={{ flex: 1, gap: 2 }}>
        {title && <T v="strong" style={{ color: danger ? C.danger : C.ink }}>{title}</T>}
        <T v="body" style={{ fontSize: 13.5, color: danger ? '#8A2016' : C.ink2 }}>{text}</T>
      </View>
    </View>
  );
}

function PickOption({ icon, title, sub, onPress }: { icon: IconName; title: string; sub: string; onPress: () => void }) {
  return (
    <Press haptic="light" scaleTo={0.985} onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 16, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line }}>
      <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: C.shell, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={21} color={C.ink} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <T v="strong">{title}</T>
        <T v="small">{sub}</T>
      </View>
      <Icon name="chevron-forward" size={16} color={C.ink5} />
    </Press>
  );
}

/** Alternate email — a personal address, needed to submit; saved on its own. */
function AltEmail({ identity, disabled, error, onSaved }: { identity: Identity; disabled: boolean; error?: string; onSaved: () => void }) {
  const [editing, setEditing] = useState(!identity.alternateEmail);
  const [value, setValue] = useState(identity.alternateEmail);
  const [problem, setProblem] = useState<string | undefined>();
  const save = useMutation({
    mutationFn: () => api.put<{ alternateEmail: string }>('/placement/me/alternate-email', { email: value.trim() }),
    onSuccess: () => {
      setEditing(false);
      setProblem(undefined);
      onSaved();
    },
    onError: (e: Error) => setProblem(e instanceof ApiError ? (e.details?.[0]?.message ?? e.message) : e.message),
  });
  if (disabled || !editing)
    return (
      <Pair>
        <ReadValue label="Alternate email" value={identity.alternateEmail} path="identity.alternateEmail" />
        {!disabled && (
          <View style={{ alignItems: 'flex-end', justifyContent: 'center' }}>
            <SmallButton icon="create-outline" label="Change" onPress={() => setEditing(true)} />
          </View>
        )}
      </Pair>
    );
  const check = () => (/^\S+@\S+\.\S+$/.test(value.trim()) ? save.mutate() : setProblem('Enter a valid email, like name@gmail.com'));
  return (
    <TextField
      label="Alternate email"
      required
      path="identity.alternateEmail"
      keyboardType="email-address"
      placeholder="name@gmail.com"
      hint="A personal email we can also reach you on — not your college email. You need it to submit."
      error={problem ?? error}
      value={value}
      onChange={(x) => {
        setValue(x);
        setProblem(undefined);
      }}
      right={
        <Press haptic="select" onPress={check} disabled={save.isPending || !value.trim()} style={{ marginRight: 5, paddingHorizontal: 12, height: 36, borderRadius: 9, backgroundColor: value.trim() ? C.ink : C.shell, justifyContent: 'center' }}>
          <T style={{ fontFamily: F.semibold, fontSize: 13, color: value.trim() ? C.white : C.ink4 }}>{save.isPending ? 'Saving…' : 'Save'}</T>
        </Press>
      }
    />
  );
}
