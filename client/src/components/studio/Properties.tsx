'use client';

/**
 * The right panel. One object: its box, content, style, timing, animations and keyframes. Several: align, group, order.
 * Nothing picked: the scene (length, background, transition, notes, narration) and the project (theme, aspect ratio).
 */
import { useId, type ReactNode } from 'react';
import { EASINGS, ICONS, OBJECT_DEFAULTS, THEMES, anim, type AnimationDoc, type Anim, type Aspect, type Easing, type KeyProp, type ObjectType, type SceneObject, type ThemeId } from '@motion/index';
import { Button, Select, Textarea, Input } from '@/components/ui';
import { cx } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { fmtMs } from '@/lib/studio';
import { PRESETS } from './Library';
import { addKeyframe, align, changeAspect, editBox, group, mapObjects, mapScene, removeObjects, reorder, setBox, ungroup, type Align } from './ops';
import { useEditor } from './store';

export type PanelTab = 'design' | 'animate';

function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="border-b border-line px-3 py-3">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-11 font-semibold uppercase tracking-[.05em] text-ink-4">{title}</h3>
        {action}
      </div>
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  return (
    <div className="grid grid-cols-[76px_1fr] items-center gap-2">
      <label htmlFor={id} className="truncate text-12 text-ink-3">
        {label}
      </label>
      <div id={id} className="min-w-0">
        {children}
      </div>
    </div>
  );
}

const small = 'h-7 px-2 text-12';

function Num({ value, onChange, onDone, step = 1, min, max, suffix, label }: { value: number; onChange: (v: number) => void; onDone?: () => void; step?: number; min?: number; max?: number; suffix?: string; label: string }) {
  return (
    <span className="relative flex items-center">
      <input
        type="number"
        aria-label={label}
        value={Number.isFinite(value) ? Math.round(value * 100) / 100 : 0}
        step={step}
        min={min}
        max={max}
        onChange={(ev) => ev.target.value !== '' && onChange(Number(ev.target.value))}
        onBlur={onDone}
        className="h-7 w-full rounded-6 border border-control bg-white px-2 pr-6 font-mono text-12 text-ink focus:border-accent focus:outline-none"
      />
      {suffix && <span className="pointer-events-none absolute right-2 text-10 text-ink-4">{suffix}</span>}
    </span>
  );
}

function Color({ value, onChange, label }: { value: string | undefined; onChange: (v: string | undefined) => void; label: string }) {
  const hex = value && /^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff';
  return (
    <span className="flex items-center gap-1.5">
      <input type="color" aria-label={label} value={hex} onChange={(ev) => onChange(ev.target.value)} className="h-7 w-8 cursor-pointer rounded-6 border border-control bg-white p-0.5" />
      <input aria-label={`${label} (hex)`} value={value ?? ''} placeholder="Theme" onChange={(ev) => onChange(ev.target.value || undefined)} className="h-7 min-w-0 flex-1 rounded-6 border border-control bg-white px-2 font-mono text-11 focus:border-accent focus:outline-none" />
    </span>
  );
}

function IconBtn({ icon, label, onClick, on, d }: { icon?: IconName; d?: string; label: string; onClick: () => void; on?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={on} onClick={onClick} className={cx('flex h-7 w-7 items-center justify-center rounded-6 border', on ? 'border-accent bg-accent-wash text-accent' : 'border-transparent text-ink-2 hover:bg-shell')}>
      <Icon name={icon} d={d} size={14} />
    </button>
  );
}

const ALIGN: Array<{ how: Align; label: string; d: string }> = [
  { how: 'left', label: 'Align left', d: 'M4 4v16M8 8h10M8 16h6' },
  { how: 'hcenter', label: 'Align centre', d: 'M12 4v16M6 8h12M8 16h8' },
  { how: 'right', label: 'Align right', d: 'M20 4v16M6 8h10M10 16h6' },
  { how: 'top', label: 'Align top', d: 'M4 4h16M8 8v10M16 8v6' },
  { how: 'vmiddle', label: 'Align middle', d: 'M4 12h16M8 6v12M16 8v8' },
  { how: 'bottom', label: 'Align bottom', d: 'M4 20h16M8 6v10M16 10v6' },
];

export function Properties({ tab, onTab, focusAnim }: { tab: PanelTab; onTab: (t: PanelTab) => void; focusAnim: string | null }) {
  const e = useEditor();
  const { doc, scene: si, sel, time } = e.s;
  const scene = doc.scenes[si]!;
  const picked = scene.objects.filter((o) => sel.includes(o.id));

  if (!picked.length) return <SceneProps />;
  if (picked.length > 1)
    return (
      <div>
        <Section title={`${picked.length} objects`}>
          <div className="flex flex-wrap gap-0.5">
            {ALIGN.map((a) => (
              <IconBtn key={a.how} d={a.d} label={a.label} onClick={() => e.commit((d) => align(d, si, sel, a.how, time))} />
            ))}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <Button size="sm" onClick={() => e.commit((d) => group(d, si, sel))}>
              Group
            </Button>
            <Button size="sm" onClick={() => e.commit((d) => ungroup(d, si, sel))}>
              Ungroup
            </Button>
            <Button size="sm" onClick={() => e.commit((d) => reorder(d, si, sel, 'front'))}>
              Bring to front
            </Button>
            <Button size="sm" onClick={() => e.commit((d) => reorder(d, si, sel, 'back'))}>
              Send to back
            </Button>
            <Button size="sm" onClick={() => e.commit((d) => mapObjects(d, si, sel, (o) => ({ ...o, locked: !picked.every((p) => p.locked) })))}>
              {picked.every((p) => p.locked) ? 'Unlock' : 'Lock'}
            </Button>
            <Button size="sm" variant="danger" onClick={() => e.commit((d) => removeObjects(d, si, sel), { sel: [] })}>
              Delete
            </Button>
          </div>
        </Section>
      </div>
    );

  const o = picked[0]!;
  const set = (fn: (o: SceneObject) => SceneObject, live = false) => (live ? e.live : e.commit)((d) => mapObjects(d, si, [o.id], fn));
  const box = editBox(o, scene, doc, time);
  const keyed = (p: KeyProp) => o.keyframes.some((k) => k.prop === p);
  const boxField = (p: KeyProp, label: string, step = 1, suffix?: string, min?: number, max?: number) => (
    <span className="flex items-center gap-1">
      <Num label={label} value={p === 'scale' ? 1 : box[p as keyof typeof box]} step={step} suffix={suffix} min={min} max={max} onChange={(v) => set((x) => setBox(x, { [p]: v }, time), true)} onDone={e.end} />
      <button type="button" title={keyed(p) ? `${label} is animated — a keyframe is added at the playhead when you change it` : `Animate ${label}: add a keyframe at the playhead`} aria-label={`Keyframe ${label}`} onClick={() => set((x) => addKeyframe(x, p, time, box[p as keyof typeof box] ?? 0))} className={cx('h-3 w-3 shrink-0 rotate-45 border', keyed(p) ? 'border-[#B26B00] bg-[#F59E0B]' : 'border-ink-5 hover:border-ink')} />
    </span>
  );

  return (
    <div>
      <div className="flex items-center gap-1 border-b border-line px-3 py-2">
        <Input aria-label="Object name" value={o.name} onChange={(ev) => set((x) => ({ ...x, name: ev.target.value.slice(0, 80) }), true)} onBlur={e.end} className="h-7 flex-1 px-2 text-12 font-semibold" />
        <IconBtn icon="lock" label={o.locked ? 'Unlock' : 'Lock'} on={o.locked} onClick={() => set((x) => ({ ...x, locked: !x.locked }))} />
        <IconBtn icon={o.hidden ? 'volumeOff' : 'eye'} label={o.hidden ? 'Show' : 'Hide'} on={o.hidden} onClick={() => set((x) => ({ ...x, hidden: !x.hidden }))} />
        <IconBtn icon="trash" label="Delete" onClick={() => e.commit((d) => removeObjects(d, si, [o.id]), { sel: [] })} />
      </div>
      <div role="tablist" aria-label="Object panel" className="flex gap-1 border-b border-line px-3 py-1.5">
        {(['design', 'animate'] as const).map((t) => (
          <button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => onTab(t)} className={cx('rounded-6 px-2.5 py-1 text-12 font-medium', tab === t ? 'bg-ink text-white' : 'text-ink-3 hover:bg-shell')}>
            {t === 'design' ? 'Design' : `Animate${o.anims.length + o.keyframes.length ? ` · ${o.anims.length + o.keyframes.length}` : ''}`}
          </button>
        ))}
      </div>
      {tab === 'design' ? (
        <>
          {o.type !== 'connector' && (
            <Section title="Position and size">
              <div className="grid grid-cols-2 gap-1.5">
                <Row label="X">{boxField('x', 'X')}</Row>
                <Row label="Y">{boxField('y', 'Y')}</Row>
                <Row label="Width">{boxField('w', 'Width', 1, '', 1)}</Row>
                <Row label="Height">{boxField('h', 'Height', 1, '', 1)}</Row>
                <Row label="Rotate">{boxField('rotation', 'Rotation', 1, '°')}</Row>
                <Row label="Opacity">{boxField('opacity', 'Opacity', 0.05, '', 0, 1)}</Row>
              </div>
              <div className="flex flex-wrap gap-0.5">
                {ALIGN.map((a) => (
                  <IconBtn key={a.how} d={a.d} label={`${a.label} on the stage`} onClick={() => e.commit((d) => align(d, si, [o.id], a.how, time))} />
                ))}
                <span className="mx-1 w-px bg-line" />
                <IconBtn icon="chevUp" label="Bring forward" onClick={() => e.commit((d) => reorder(d, si, [o.id], 'forward'))} />
                <IconBtn icon="chevDown" label="Send backward" onClick={() => e.commit((d) => reorder(d, si, [o.id], 'backward'))} />
              </div>
            </Section>
          )}
          <ContentProps o={o} set={set} />
          <StyleProps o={o} set={set} />
        </>
      ) : (
        <AnimateProps o={o} set={set} focusAnim={focusAnim} />
      )}
    </div>
  );
}

type Setter = (fn: (o: SceneObject) => SceneObject, live?: boolean) => void;
const lines = (v: string[] | undefined) => (v ?? []).join('\n');
const fromLines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 40);

function ContentProps({ o, set }: { o: SceneObject; set: Setter }) {
  const e = useEditor();
  const p = o.props;
  const prop = (patch: Partial<SceneObject['props']>, live = true) => set((x) => ({ ...x, props: { ...x.props, ...patch } }), live);
  const area = (label: string, value: string, onChange: (v: string) => void, mono = false, rows = 4) => (
    <label className="text-12 text-ink-3">
      {label}
      <Textarea rows={rows} value={value} onChange={(ev) => onChange(ev.target.value)} onBlur={e.end} className={cx('mt-1 text-12', mono && 'font-mono')} />
    </label>
  );
  const body: ReactNode[] = [];
  const T = o.type;
  if (['text', 'callout', 'rect', 'ellipse', 'triangle', 'diamond', 'flow', 'line', 'arrow', 'connector'].includes(T)) body.push(<div key="t">{area('Text', p.text ?? '', (v) => prop({ text: v }), false, T === 'text' || T === 'callout' ? 4 : 2)}</div>);
  if (T === 'flow')
    body.push(
      <Row key="shape" label="Shape">
        <Select value={p.shape ?? 'process'} onChange={(ev) => prop({ shape: ev.target.value as never }, false)} className={small}>
          <option value="process">Process</option>
          <option value="decision">Decision</option>
          <option value="terminator">Start / end</option>
          <option value="io">Input / output</option>
          <option value="data">Data store</option>
        </Select>
      </Row>,
    );
  if (T === 'icon')
    body.push(
      <div key="icons" className="grid grid-cols-6 gap-1">
        {Object.entries(ICONS).map(([id, ic]) => (
          <button key={id} type="button" title={ic.label} aria-label={ic.label} aria-pressed={p.icon === id} onClick={() => prop({ icon: id }, false)} className={cx('flex aspect-square items-center justify-center rounded-6 border', p.icon === id ? 'border-accent bg-accent-wash' : 'border-card hover:border-ink')}>
            <Icon d={ic.d} size={14} />
          </button>
        ))}
      </div>,
    );
  if (T === 'image')
    body.push(
      <Row key="img" label="Picture">
        <Select value={p.assetId ?? ''} onChange={(ev) => prop({ assetId: ev.target.value || undefined }, false)} className={small}>
          <option value="">None</option>
          {e.assets.filter((a) => a.kind === 'IMAGE').map((a) => (
            <option key={a.id} value={a.id}>
              {a.fileName}
            </option>
          ))}
        </Select>
      </Row>,
      <Row key="fit" label="Fit">
        <Select value={p.fit ?? 'contain'} onChange={(ev) => prop({ fit: ev.target.value as never }, false)} className={small}>
          <option value="contain">Whole picture</option>
          <option value="cover">Fill the box</option>
        </Select>
      </Row>,
    );
  if (T === 'variable' || T === 'memory') {
    if (T === 'variable') body.push(<Row key="n" label="Name"><Input value={p.name ?? ''} onChange={(ev) => prop({ name: ev.target.value })} onBlur={e.end} className={cx(small, 'font-mono')} /></Row>, <Row key="dt" label="Type"><Input value={p.dataType ?? ''} onChange={(ev) => prop({ dataType: ev.target.value })} onBlur={e.end} className={small} /></Row>);
    if (T === 'memory') body.push(<Row key="a" label="Address"><Input value={p.address ?? ''} onChange={(ev) => prop({ address: ev.target.value })} onBlur={e.end} className={cx(small, 'font-mono')} /></Row>, <Row key="l" label="Label"><Input value={p.label ?? ''} onChange={(ev) => prop({ label: ev.target.value })} onBlur={e.end} className={small} /></Row>);
    body.push(<Row key="v" label="Value"><Input value={p.value ?? ''} onChange={(ev) => prop({ value: ev.target.value })} onBlur={e.end} className={cx(small, 'font-mono')} /></Row>);
  }
  if (['array', 'linkedlist', 'stack', 'queue', 'tree'].includes(T)) {
    body.push(<div key="vals">{area('Values (one per line)', lines(p.values), (v) => prop({ values: fromLines(v) }), true)}</div>);
    body.push(<Row key="active" label="Highlight"><Input value={(p.active ?? []).join(', ')} placeholder="Indexes, e.g. 0, 2" onChange={(ev) => prop({ active: ev.target.value.split(/[,\s]+/).map(Number).filter((n) => Number.isInteger(n) && n >= 0) })} onBlur={e.end} className={cx(small, 'font-mono')} /></Row>);
    if (T === 'array') body.push(<Row key="ix" label="Indexes"><input type="checkbox" checked={p.showIndex !== false} onChange={(ev) => prop({ showIndex: ev.target.checked }, false)} /></Row>);
    if (T === 'array' || T === 'linkedlist') body.push(<Row key="lb" label="Label"><Input value={p.label ?? ''} onChange={(ev) => prop({ label: ev.target.value })} onBlur={e.end} className={small} /></Row>);
    if (T === 'tree') body.push(<Row key="par" label="Parents"><Input value={(p.parents ?? []).join(', ')} placeholder="-1, 0, 0, 1, 1" onChange={(ev) => prop({ parents: ev.target.value.split(/[,\s]+/).filter(Boolean).map(Number).filter(Number.isInteger) })} onBlur={e.end} className={cx(small, 'font-mono')} /></Row>);
  }
  if (T === 'code') {
    body.push(<div key="code">{area('Code (shown, never run)', p.code ?? '', (v) => prop({ code: v }), true, 8)}</div>);
    body.push(<Row key="lang" label="Language"><Select value={p.language ?? 'python'} onChange={(ev) => prop({ language: ev.target.value }, false)} className={small}>{['python', 'javascript', 'c', 'cpp', 'java', 'sql', 'text'].map((l) => <option key={l}>{l}</option>)}</Select></Row>);
    body.push(<Row key="hl" label="Highlight"><Input value={(p.active ?? []).map((n) => n + 1).join(', ')} placeholder="Line numbers" onChange={(ev) => prop({ active: ev.target.value.split(/[,\s]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0).map((n) => n - 1) })} onBlur={e.end} className={cx(small, 'font-mono')} /></Row>);
  }
  if (T === 'table') {
    body.push(<div key="rows">{area('Rows — cells split by |', (p.rows ?? []).map((r) => r.join(' | ')).join('\n'), (v) => prop({ rows: v.split('\n').filter((l) => l.trim()).slice(0, 30).map((l) => l.split('|').map((c) => c.trim()).slice(0, 12)) }), false, 5)}</div>);
    body.push(<Row key="hd" label="Header row"><input type="checkbox" checked={p.header !== false} onChange={(ev) => prop({ header: ev.target.checked }, false)} /></Row>);
  }
  if (T === 'chart') {
    body.push(<Row key="ct" label="Chart"><Select value={p.chartType ?? 'column'} onChange={(ev) => prop({ chartType: ev.target.value as never }, false)} className={small}><option value="column">Columns</option><option value="line">Line</option><option value="pie">Pie</option></Select></Row>);
    body.push(<div key="data">{area('Data — label: value, one per line', (p.labels ?? []).map((l, i) => `${l}: ${p.data?.[i] ?? 0}`).join('\n'), (v) => {
      const rows = v.split('\n').map((l) => /^(.*?):\s*(-?[\d.]+)\s*$/.exec(l.trim())).filter(Boolean).slice(0, 40);
      prop({ labels: rows.map((m) => m![1]!.trim()), data: rows.map((m) => Number(m![2])) });
    }, false, 5)}</div>);
  }
  if (T === 'timeline' || T === 'steps') {
    body.push(<div key="items">{area('Items — title | detail, one per line', (p.items ?? []).map((it) => (it.text ? `${it.title} | ${it.text}` : it.title)).join('\n'), (v) => prop({ items: v.split('\n').filter((l) => l.trim()).slice(0, 20).map((l) => { const [t, ...rest] = l.split('|'); return { title: t!.trim(), ...(rest.length ? { text: rest.join('|').trim() } : {}) }; }) }), false, 5)}</div>);
    body.push(<Row key="active" label="Active"><Input value={(p.active ?? []).map((n) => n + 1).join(', ')} placeholder="Item numbers" onChange={(ev) => prop({ active: ev.target.value.split(/[,\s]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0).map((n) => n - 1) })} onBlur={e.end} className={cx(small, 'font-mono')} /></Row>);
  }
  if (T === 'line' || T === 'arrow' || T === 'connector')
    body.push(
      <div key="heads" className="flex gap-3 text-12">
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={!!p.headStart} onChange={(ev) => prop({ headStart: ev.target.checked }, false)} /> Start arrow</label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={T === 'arrow' || T === 'connector' ? p.headEnd !== false : !!p.headEnd} onChange={(ev) => prop({ headEnd: ev.target.checked }, false)} /> End arrow</label>
      </div>,
    );
  if (T === 'callout') body.push(<Row key="tail" label="Pointer"><Select value={p.tail ?? 'down'} onChange={(ev) => prop({ tail: ev.target.value as never }, false)} className={small}>{['down', 'up', 'left', 'right'].map((d) => <option key={d}>{d}</option>)}</Select></Row>);
  if (!body.length) return null;
  return <Section title={OBJECT_DEFAULTS[o.type as ObjectType]?.label ?? 'Content'}>{body}</Section>;
}

function StyleProps({ o, set }: { o: SceneObject; set: Setter }) {
  const e = useEditor();
  const s = o.style;
  const st = (patch: Partial<SceneObject['style']>, live = true) => set((x) => ({ ...x, style: { ...x.style, ...patch } }), live);
  const hasText = !['image', 'icon', 'line', 'connector'].includes(o.type) || !!o.props.text;
  return (
    <Section title="Style">
      {!['text', 'line', 'arrow', 'connector', 'icon'].includes(o.type) && <Row label="Fill"><Color label="Fill" value={s.fill} onChange={(v) => st({ fill: v }, false)} /></Row>}
      <Row label="Stroke"><Color label="Stroke" value={s.stroke} onChange={(v) => st({ stroke: v }, false)} /></Row>
      <div className="grid grid-cols-2 gap-1.5">
        <Row label="Width"><Num label="Stroke width" value={s.strokeWidth ?? 2} min={0} max={40} onChange={(v) => st({ strokeWidth: v })} onDone={e.end} /></Row>
        <Row label="Radius"><Num label="Corner radius" value={s.radius ?? 8} min={0} max={500} onChange={(v) => st({ radius: v })} onDone={e.end} /></Row>
      </div>
      <label className="flex items-center gap-1.5 text-12 text-ink-3"><input type="checkbox" checked={!!s.dash} onChange={(ev) => st({ dash: ev.target.checked }, false)} /> Dashed line</label>
      {hasText && (
        <>
          <div className="grid grid-cols-2 gap-1.5">
            <Select aria-label="Font" value={s.fontFamily ?? 'sans'} onChange={(ev) => st({ fontFamily: ev.target.value as never }, false)} className={small}>
              <option value="sans">Sans</option>
              <option value="mono">Monospace</option>
            </Select>
            <Select aria-label="Weight" value={s.fontWeight ?? 500} onChange={(ev) => st({ fontWeight: Number(ev.target.value) as never }, false)} className={small}>
              <option value={400}>Regular</option>
              <option value={500}>Medium</option>
              <option value={600}>Semibold</option>
              <option value={700}>Bold</option>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <Row label="Size"><Num label="Font size" value={s.fontSize ?? 24} min={6} max={200} onChange={(v) => st({ fontSize: v })} onDone={e.end} /></Row>
            <Row label="Line"><Num label="Line height" value={s.lineHeight ?? 1.3} step={0.05} min={0.8} max={3} onChange={(v) => st({ lineHeight: v })} onDone={e.end} /></Row>
          </div>
          <div className="flex items-center gap-1">
            {(['left', 'center', 'right'] as const).map((a) => (
              <IconBtn key={a} label={`Align text ${a}`} on={(s.align ?? (o.type === 'text' ? 'left' : 'center')) === a} d={a === 'left' ? 'M4 6h16M4 12h10M4 18h14' : a === 'center' ? 'M4 6h16M7 12h10M5 18h14' : 'M4 6h16M10 12h10M6 18h14'} onClick={() => st({ align: a }, false)} />
            ))}
            <IconBtn label="Italic" on={!!s.italic} d="M10 4h8M6 20h8M14 4l-4 16" onClick={() => st({ italic: !s.italic }, false)} />
          </div>
          <Row label="Text colour"><Color label="Text colour" value={s.color} onChange={(v) => st({ color: v }, false)} /></Row>
        </>
      )}
    </Section>
  );
}

function AnimateProps({ o, set, focusAnim }: { o: SceneObject; set: Setter; focusAnim: string | null }) {
  const e = useEditor();
  const { doc, scene: si, time } = e.s;
  const scene = doc.scenes[si]!;
  const updA = (id: string, patch: Partial<Anim>, live = true) => set((x) => ({ ...x, anims: x.anims.map((a) => (a.id === id ? { ...a, ...patch } : a)) }), live);
  const updP = (a: Anim, patch: NonNullable<Anim['params']>, live = true) => updA(a.id, { params: { ...(a.params ?? {}), ...patch } }, live);
  return (
    <>
      <Section title="On screen">
        <div className="grid grid-cols-2 gap-1.5">
          <Row label="From"><Num label="Visible from (s)" value={o.start / 1000} step={0.1} min={0} suffix="s" onChange={(v) => set((x) => ({ ...x, start: Math.round(v * 1000) }), true)} onDone={e.end} /></Row>
          <Row label="Until"><Num label="Visible until (s)" value={(o.end ?? scene.duration) / 1000} step={0.1} min={0} suffix="s" onChange={(v) => set((x) => ({ ...x, end: Math.round(v * 1000) >= scene.duration ? null : Math.round(v * 1000) }), true)} onDone={e.end} /></Row>
        </div>
      </Section>
      <Section
        title="Animations"
        action={
          <Select aria-label="Add an animation" value="" onChange={(ev) => { const p = PRESETS.find((x) => x.id === ev.target.value); if (p) set((x) => ({ ...x, anims: [...x.anims, p.make(time, x)] })); }} className="h-7 w-32 px-1.5 text-12">
            <option value="">+ Add at {fmtMs(time)}</option>
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </Select>
        }
      >
        {!o.anims.length && <p className="text-12 text-ink-3">None yet. Add one — it starts at the playhead.</p>}
        {o.anims.map((a) => (
          <div key={a.id} className={cx('rounded-8 border p-2', focusAnim === a.id ? 'border-accent bg-accent-sel' : 'border-card')}>
            <div className="mb-1.5 flex items-center gap-1">
              <Select aria-label="Effect" value={a.preset} onChange={(ev) => { const p = PRESETS.find((x) => x.id === ev.target.value)!; const n = p.make(a.at, o); updA(a.id, { preset: n.preset, params: n.params, easing: n.easing }, false); }} className="h-7 flex-1 px-1.5 text-12 font-medium">
                {PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </Select>
              <IconBtn icon="trash" label="Remove animation" onClick={() => set((x) => ({ ...x, anims: x.anims.filter((y) => y.id !== a.id) }))} />
            </div>
            <div className="grid grid-cols-3 gap-1">
              <label className="text-10 text-ink-4">Start<Num label="Start (s)" value={a.at / 1000} step={0.1} min={0} onChange={(v) => updA(a.id, { at: Math.round(v * 1000) })} onDone={e.end} /></label>
              <label className="text-10 text-ink-4">Delay<Num label="Delay (s)" value={a.delay / 1000} step={0.1} min={0} onChange={(v) => updA(a.id, { delay: Math.round(v * 1000) })} onDone={e.end} /></label>
              <label className="text-10 text-ink-4">Length<Num label="Duration (s)" value={a.duration / 1000} step={0.1} min={0} onChange={(v) => updA(a.id, { duration: Math.round(v * 1000) })} onDone={e.end} /></label>
            </div>
            <div className="mt-1 grid grid-cols-2 gap-1">
              <Select aria-label="Easing" value={a.easing} onChange={(ev) => updA(a.id, { easing: ev.target.value as Easing }, false)} className="h-7 px-1.5 text-12">
                {EASINGS.map((x) => (
                  <option key={x} value={x}>{x}</option>
                ))}
              </Select>
              {(a.preset === 'slideIn' || a.preset === 'slideOut' || a.preset === 'reveal') && (
                <Select aria-label="Direction" value={a.params?.direction ?? (a.preset === 'reveal' ? 'right' : 'left')} onChange={(ev) => updP(a, { direction: ev.target.value as never }, false)} className="h-7 px-1.5 text-12">
                  {['left', 'right', 'up', 'down'].map((d) => <option key={d}>{d}</option>)}
                </Select>
              )}
              {['zoomIn', 'zoomOut', 'scale', 'pulse'].includes(a.preset) && <Num label="Factor" value={a.params?.factor ?? 1} step={0.05} min={0} max={20} onChange={(v) => updP(a, { factor: v })} onDone={e.end} />}
              {a.preset === 'rotate' && <Num label="Degrees" value={a.params?.degrees ?? 360} suffix="°" onChange={(v) => updP(a, { degrees: v })} onDone={e.end} />}
              {(a.preset === 'slideIn' || a.preset === 'slideOut' || a.preset === 'bounce') && <Num label="Distance" value={a.params?.distance ?? 200} min={0} onChange={(v) => updP(a, { distance: v })} onDone={e.end} />}
              {a.preset === 'stagger' && <Num label="Step (s)" value={(a.params?.step ?? 250) / 1000} step={0.05} min={0} onChange={(v) => updP(a, { step: Math.round(v * 1000) })} onDone={e.end} />}
              {a.preset === 'highlight' && <Input aria-label="Part index" placeholder="Part # (optional)" value={a.params?.index != null ? String(a.params.index + 1) : ''} onChange={(ev) => { const n = Number(ev.target.value); updP(a, { index: ev.target.value && Number.isInteger(n) && n > 0 ? n - 1 : undefined }); }} onBlur={e.end} className={small} />}
            </div>
            {a.preset === 'movePath' && (
              <label className="mt-1 block text-10 text-ink-4">
                Path points (x, y from its spot), one per line
                <Textarea rows={3} value={(a.params?.points ?? []).map((p) => `${p.x}, ${p.y}`).join('\n')} onChange={(ev) => updP(a, { points: ev.target.value.split('\n').map((l) => l.split(',').map(Number)).filter((p) => p.length === 2 && p.every(Number.isFinite)).slice(0, 20).map(([x, y]) => ({ x: x!, y: y! })) })} onBlur={e.end} className="mt-0.5 font-mono text-11" />
              </label>
            )}
            {a.preset === 'transform' && (
              <div className="mt-1 grid grid-cols-3 gap-1">
                {(['x', 'y', 'w', 'h', 'rotation', 'opacity'] as const).map((k) => (
                  <label key={k} className="text-10 text-ink-4">
                    to {k}
                    <Num label={`To ${k}`} value={a.params?.to?.[k] ?? (k === 'opacity' ? 1 : k === 'rotation' ? 0 : (o as unknown as Record<string, number>)[k] ?? 0)} step={k === 'opacity' ? 0.05 : 1} onChange={(v) => updP(a, { to: { ...(a.params?.to ?? {}), [k]: v } })} onDone={e.end} />
                  </label>
                ))}
                <label className="col-span-3 text-10 text-ink-4">to fill<Color label="To fill" value={a.params?.to?.fill} onChange={(v) => updP(a, { to: { ...(a.params?.to ?? {}), fill: v } }, false)} /></label>
              </div>
            )}
          </div>
        ))}
      </Section>
      <Section title="Keyframes" action={<span className="text-11 text-ink-4">◆ beside a value adds one</span>}>
        {!o.keyframes.length && <p className="text-12 text-ink-3">Click a ◆ next to X, Y, size, rotation or opacity on the Design tab, move the playhead, then change the value — it animates between keyframes.</p>}
        {[...o.keyframes].sort((a, b) => a.t - b.t || a.prop.localeCompare(b.prop)).map((k) => (
          <div key={k.id} className="grid grid-cols-[56px_1fr_1fr_1fr_24px] items-center gap-1">
            <span className="text-12 font-medium">{k.prop}</span>
            <Num label="Time (s)" value={k.t / 1000} step={0.1} min={0} suffix="s" onChange={(v) => set((x) => ({ ...x, keyframes: x.keyframes.map((y) => (y.id === k.id ? { ...y, t: Math.round(v * 1000) } : y)) }), true)} onDone={e.end} />
            <Num label="Value" value={k.value} step={k.prop === 'opacity' || k.prop === 'scale' ? 0.05 : 1} onChange={(v) => set((x) => ({ ...x, keyframes: x.keyframes.map((y) => (y.id === k.id ? { ...y, value: v } : y)) }), true)} onDone={e.end} />
            <Select aria-label="Easing" value={k.easing} onChange={(ev) => set((x) => ({ ...x, keyframes: x.keyframes.map((y) => (y.id === k.id ? { ...y, easing: ev.target.value as Easing } : y)) }))} className="h-7 px-1 text-11">
              {EASINGS.map((x) => <option key={x}>{x}</option>)}
            </Select>
            <IconBtn icon="x" label="Remove keyframe" onClick={() => set((x) => ({ ...x, keyframes: x.keyframes.filter((y) => y.id !== k.id) }))} />
          </div>
        ))}
        <Button size="sm" onClick={() => set((x) => addKeyframe(x, 'scale', time, 1))}>Add a scale keyframe at {fmtMs(time)}</Button>
      </Section>
    </>
  );
}

function SceneProps() {
  const e = useEditor();
  const { doc, scene: si } = e.s;
  const scene = doc.scenes[si]!;
  const names = new Map(e.assets.map((a) => [a.id, a]));
  const upd = (patch: Partial<typeof scene>, live = false) => (live ? e.live : e.commit)((d) => mapScene(d, si, (s) => ({ ...s, ...patch })));
  return (
    <div>
      <Section title="Scene">
        <Row label="Name"><Input value={scene.name} onChange={(ev) => upd({ name: ev.target.value.slice(0, 80) }, true)} onBlur={e.end} className={small} /></Row>
        <Row label="Length"><Num label="Scene length (s)" value={scene.duration / 1000} step={0.5} min={0.5} max={600} suffix="s" onChange={(v) => upd({ duration: Math.max(500, Math.round(v * 1000)) }, true)} onDone={e.end} /></Row>
        <Row label="Background"><Color label="Background" value={scene.background || undefined} onChange={(v) => upd({ background: v ?? '' })} /></Row>
        <Row label="Transition">
          <span className="grid grid-cols-2 gap-1">
            <Select aria-label="Transition" value={scene.transition.type} onChange={(ev) => upd({ transition: { ...scene.transition, type: ev.target.value as never } })} className={small}>
              {['none', 'fade', 'slide', 'wipe', 'zoom'].map((t) => <option key={t}>{t}</option>)}
            </Select>
            <Num label="Transition length (s)" value={scene.transition.duration / 1000} step={0.1} min={0} max={5} suffix="s" onChange={(v) => upd({ transition: { ...scene.transition, duration: Math.round(v * 1000) } }, true)} onDone={e.end} />
          </span>
        </Row>
        {scene.transition.type === 'slide' && (
          <Row label="From">
            <Select value={scene.transition.direction ?? 'left'} onChange={(ev) => upd({ transition: { ...scene.transition, direction: ev.target.value as never } })} className={small}>
              {['left', 'right', 'up', 'down'].map((d) => <option key={d}>{d}</option>)}
            </Select>
          </Row>
        )}
        <label className="text-12 text-ink-3">
          Script / narration notes
          <Textarea rows={4} value={scene.notes ?? ''} onChange={(ev) => upd({ notes: ev.target.value.slice(0, 6000) }, true)} onBlur={e.end} className="mt-1 text-12" />
        </label>
      </Section>
      <Section title="Narration">
        {!scene.narration.length && <p className="text-12 text-ink-3">Record or upload narration from Audio on the left.</p>}
        {scene.narration.map((c) => (
          <div key={c.id} className="rounded-8 border border-card p-2">
            <div className="mb-1 flex items-center gap-1">
              <span className="min-w-0 flex-1 truncate text-12 font-medium">{c.label || names.get(c.assetId)?.fileName || 'Audio'}</span>
              <IconBtn icon="x" label="Remove narration" onClick={() => upd({ narration: scene.narration.filter((x) => x.id !== c.id) })} />
            </div>
            <div className="grid grid-cols-4 gap-1">
              {(['start', 'trim', 'duration'] as const).map((k) => (
                <label key={k} className="text-10 text-ink-4">
                  {k === 'trim' ? 'Skip' : k === 'start' ? 'Starts' : 'Plays'}
                  <Num label={k} value={c[k] / 1000} step={0.1} min={0} onChange={(v) => upd({ narration: scene.narration.map((x) => (x.id === c.id ? { ...x, [k]: Math.round(v * 1000) } : x)) }, true)} onDone={e.end} />
                </label>
              ))}
              <label className="text-10 text-ink-4">
                Volume
                <Num label="Volume" value={c.volume} step={0.1} min={0} max={2} onChange={(v) => upd({ narration: scene.narration.map((x) => (x.id === c.id ? { ...x, volume: v } : x)) }, true)} onDone={e.end} />
              </label>
            </div>
            {c.start + c.duration > scene.duration && <p className="mt-1 text-11 text-warn">Runs past the scene’s end — it is cut there. Lengthen the scene to fit it ({fmtMs(c.start + c.duration)}).</p>}
          </div>
        ))}
        {scene.narration.length > 0 && (
          <Button size="sm" onClick={() => upd({ duration: Math.max(scene.duration, ...scene.narration.map((c) => c.start + c.duration + 400)) })}>
            Fit the scene to its narration
          </Button>
        )}
      </Section>
      <ProjectProps doc={doc} />
    </div>
  );
}

function ProjectProps({ doc }: { doc: AnimationDoc }) {
  const e = useEditor();
  return (
    <Section title="Project">
      <Row label="Theme">
        <Select value={doc.theme} onChange={(ev) => e.commit((d) => ({ ...d, theme: ev.target.value as ThemeId }))} className={small}>
          {Object.values(THEMES).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </Select>
      </Row>
      <Row label="Aspect">
        <Select value={doc.aspect} onChange={(ev) => e.commit((d) => changeAspect(d, ev.target.value as Aspect))} className={small}>
          <option value="16:9">16:9 · widescreen</option>
          <option value="4:3">4:3 · classic</option>
          <option value="1:1">1:1 · square</option>
          <option value="9:16">9:16 · vertical</option>
        </Select>
      </Row>
      <p className="text-11 text-ink-4">
        {doc.scenes.length} scene{doc.scenes.length === 1 ? '' : 's'} · {fmtMs(doc.scenes.reduce((n, s) => n + s.duration, 0))} in all
      </p>
    </Section>
  );
}

export const _anim = anim;
