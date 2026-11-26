'use client';

/**
 * Report settings → the outline on the left: the page's parts grouped (Page, Header, Body, Footer, Not shown).
 * Select an item to see its properties at the top; drag a block to any place in Header / Body / Footer or into
 * Not shown — a line shows where it lands. Order in a list is order on the page.
 */
import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import { MenuItem, Popover } from '@/components/ui';
import { cx } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { freeBlocks, inSlot, SLOT_LABEL, type Block, type ReportTemplate, type SlotId } from '../template';
import s from './settings.module.css';

/** What the properties panel shows. */
export type Selection = { type: 'block'; id: string } | { type: 'page' | 'branding' | 'watermark' | 'header' | 'table' };
export const KIND_ICON: Record<Block['kind'], IconName> = { logo: 'building', text: 'file', summary: 'chart', divider: 'density', signature: 'edit' };
export const KIND_LABEL: Record<Block['kind'], string> = { logo: 'Logo', text: 'Text', summary: 'Summary figures', divider: 'Divider', signature: 'Signatures' };
export const MAX_BLOCKS = 40;

/** Moves a block to `slot`, before the block now at `index` there (or last). */
export function moveBlock(t: ReportTemplate, id: string, slot: SlotId, index: number): ReportTemplate {
  const b = t.blocks.find((x) => x.id === id);
  if (!b) return t;
  const rest = t.blocks.filter((x) => x.id !== id);
  const there = rest.filter((x) => x.slot === slot && !x.pos);
  const at = index < there.length ? rest.indexOf(there[index]!) : there.length ? rest.indexOf(there[there.length - 1]!) + 1 : rest.length;
  // Moving a dragged logo into a place puts it back in the page's flow.
  rest.splice(at, 0, { ...b, slot, pos: undefined });
  return { ...t, blocks: rest };
}
export type NewKind = 'text' | 'divider' | 'logo';
export function newBlock(t: ReportTemplate, kind: NewKind): Block {
  let id = '';
  do id = `${kind}-${Math.random().toString(36).slice(2, 6)}`;
  while (t.blocks.some((b) => b.id === id));
  const name = { text: 'Text', divider: 'Divider', logo: `Logo ${t.blocks.filter((b) => b.kind === 'logo').length + 1}` }[kind];
  // A second logo usually sits opposite the first — the header's right.
  return { id, kind, name, slot: kind === 'logo' ? 'headerRight' : 'bodyBefore', text: '', style: 'body', tone: 'ink', align: 'left', size: 'md', line: 'hairline', image: '' };
}

type Drag = { id: string } | null;
type Over = { slot: SlotId; index: number } | null;
type Shared = { t: ReportTemplate; sel: Selection; invalid: Set<string>; drag: Drag; over: Over; readOnly: boolean; onSelect: (s: Selection) => void; setDrag: (d: Drag) => void; setOver: (o: Over) => void; onChange: (t: ReportTemplate) => void };

function Row({ b, x }: { b: Block; x: Shared }) {
  const on = x.sel.type === 'block' && x.sel.id === b.id;
  const hidden = b.slot === 'hidden';
  return (
    <div
      role="button"
      tabIndex={0}
      data-row={b.id}
      draggable={!x.readOnly}
      aria-pressed={on}
      aria-label={`${b.name} — ${KIND_LABEL[b.kind]}. Drag to move; Enter for its properties.`}
      title={b.kind === 'text' ? b.text || b.name : KIND_LABEL[b.kind]}
      onClick={() => x.onSelect({ type: 'block', id: b.id })}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), x.onSelect({ type: 'block', id: b.id }))}
      onDragStart={(e: DragEvent) => {
        e.dataTransfer.setData('text/plain', b.id);
        e.dataTransfer.effectAllowed = 'move';
        x.setDrag({ id: b.id });
      }}
      onDragEnd={() => (x.setDrag(null), x.setOver(null))}
      className={cx(s.row, on && s.rowOn, x.drag?.id === b.id && s.rowDragging, x.invalid.has(b.id) && s.rowError)}
    >
      <Icon name="grip" size={12} strokeWidth={3} className={s.rowGrip} />
      <Icon name={KIND_ICON[b.kind]} size={13} className={s.rowKind} />
      <span className={s.rowName}>{b.name}</span>
      {x.invalid.has(b.id) && <span className={s.rowDot} aria-label="Needs attention" />}
      <button
        type="button"
        disabled={x.readOnly}
        className={s.rowQuick}
        aria-label={hidden ? `Show ${b.name}` : `Hide ${b.name}`}
        title={hidden ? 'Show' : 'Hide'}
        onClick={(e) => {
          e.stopPropagation();
          x.onChange(moveBlock(x.t, b.id, hidden ? (b.kind === 'signature' ? 'bodyAfter' : 'bodyBefore') : 'hidden', 99));
        }}
      >
        <Icon name={hidden ? 'eye' : 'x'} size={12} />
      </button>
    </div>
  );
}

/** One place on the page: its label, its blocks, and where a dragged block would land. */
function Place({ slot, label, x }: { slot: SlotId; label?: string; x: Shared }) {
  const ref = useRef<HTMLDivElement>(null);
  const blocks = inSlot(x.t, slot).filter((b) => b.id !== x.drag?.id);
  const here = x.over?.slot === slot;
  const indexAt = (y: number) => {
    const rows = Array.from(ref.current?.querySelectorAll<HTMLElement>('[data-row]') ?? []).filter((r) => r.dataset.row !== x.drag?.id);
    const i = rows.findIndex((r) => {
      const box = r.getBoundingClientRect();
      return y < box.top + box.height / 2;
    });
    return i < 0 ? rows.length : i;
  };
  return (
    <div
      ref={ref}
      className={cx(s.place, here && s.placeOver)}
      aria-label={SLOT_LABEL[slot]}
      onDragOver={(e) => {
        if (!x.drag) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const i = indexAt(e.clientY);
        if (!here || x.over!.index !== i) x.setOver({ slot, index: i });
      }}
      onDragLeave={(e) => {
        if (!ref.current?.contains(e.relatedTarget as Node)) x.setOver(null);
      }}
      onDrop={(e) => {
        e.preventDefault();
        const id = x.drag?.id ?? e.dataTransfer.getData('text/plain');
        if (id) {
          x.onChange(moveBlock(x.t, id, slot, indexAt(e.clientY)));
          x.onSelect({ type: 'block', id });
        }
        x.setDrag(null);
        x.setOver(null);
      }}
    >
      {label && <span className={s.placeLabel}>{label}</span>}
      {blocks.map((b, i) => (
        <div key={b.id}>
          {here && x.over!.index === i && <span className={s.dropLine} aria-hidden="true" />}
          <Row b={b} x={x} />
        </div>
      ))}
      {here && x.over!.index >= blocks.length && blocks.length > 0 && <span className={s.dropLine} aria-hidden="true" />}
      {!blocks.length && <span className={cx(s.placeEmpty, here && s.placeEmptyOver)}>{slot === 'hidden' ? 'Drag a block here to hide it' : 'Drop a block here'}</span>}
    </div>
  );
}

function Item({ icon, label, hint, on, invalid, onClick }: { icon: IconName; label: string; hint?: string; on: boolean; invalid?: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={cx(s.item, on && s.rowOn)}>
      <Icon name={icon} size={13} className={s.rowKind} />
      <span className={s.rowName}>{label}</span>
      {invalid && <span className={s.rowDot} aria-label="Needs attention" />}
      {hint && <span className={s.itemHint}>{hint}</span>}
    </button>
  );
}

function Group({ title, onTitle, on, hint, children }: { title: string; onTitle?: () => void; on?: boolean; hint?: string; children: ReactNode }) {
  return (
    <div className={s.group}>
      {onTitle ? (
        <button type="button" aria-pressed={on} onClick={onTitle} className={cx(s.groupTitle, s.groupTitleButton, on && s.groupTitleOn)}>
          {title}
          {hint && <small>{hint}</small>}
        </button>
      ) : (
        <span className={s.groupTitle}>
          {title}
          {hint && <small>{hint}</small>}
        </span>
      )}
      {children}
    </div>
  );
}

/** `pageLabel` renames the first item ("This report" in a print preview, where it also holds the title). */
export function Outline({ t, sel, errors, readOnly = false, pageLabel = 'Paper & margins', maxLogos = 3, className, onSelect, onChange }: { t: ReportTemplate; sel: Selection; errors: Record<string, string>; readOnly?: boolean; pageLabel?: string; maxLogos?: number; className?: string; onSelect: (s: Selection) => void; onChange: (t: ReportTemplate) => void }) {
  const [drag, setDrag] = useState<Drag>(null);
  const [over, setOver] = useState<Over>(null);
  const invalid = new Set(Object.keys(errors).filter((k) => k.startsWith('block.')).map((k) => k.split('.')[1]!));
  // Signer problems show on the Signatures block.
  if (Object.keys(errors).some((k) => k.startsWith('signer.'))) t.blocks.filter((b) => b.kind === 'signature').forEach((b) => invalid.add(b.id));
  const x: Shared = { t, sel, invalid, drag, over, readOnly, onSelect, setDrag, setOver, onChange };
  const is = (type: Selection['type']) => sel.type === type;
  const logos = t.blocks.filter((b) => b.kind === 'logo').length;
  const add = (kind: NewKind) => {
    const b = newBlock(t, kind);
    onChange({ ...t, blocks: [...t.blocks, b] });
    onSelect({ type: 'block', id: b.id });
    if (kind === 'text') setTimeout(() => document.getElementById('rs-block-text')?.focus(), 60);
  };
  return (
    <nav className={cx(s.outline, className)} aria-label="Report parts" onDragEnd={() => (setDrag(null), setOver(null))}>
      <div className={s.outlineHead}>
        <span>Parts of the page</span>
        <Popover
          label="Add a block"
          role="menu"
          align="right"
          width={210}
          trigger={({ open, toggle, ref }) => (
            <button ref={ref as never} type="button" className={s.addBtn} aria-haspopup="menu" aria-expanded={open} disabled={readOnly || t.blocks.length >= MAX_BLOCKS} onClick={toggle} title={t.blocks.length >= MAX_BLOCKS ? `Up to ${MAX_BLOCKS} blocks` : 'Add a text block or a divider'}>
              <Icon name="plus" size={13} />Add block
            </button>
          )}
        >
          {(close) => (
            <div className="p-1">
              <MenuItem icon="file" hint="Any words" onClick={() => (close(), add('text'))}>Text block</MenuItem>
              <MenuItem icon="density" hint="A line" onClick={() => (close(), add('divider'))}>Divider</MenuItem>
              <MenuItem icon="building" hint={logos >= maxLogos ? `Up to ${maxLogos}` : 'Another image'} disabled={logos >= maxLogos} onClick={() => (close(), add('logo'))}>Logo</MenuItem>
            </div>
          )}
        </Popover>
      </div>
      <Group title="Page">
        <Item icon="file" label={pageLabel} hint={`${t.page.orientation === 'landscape' ? 'Landscape' : 'Portrait'}`} on={is('page')} onClick={() => onSelect({ type: 'page' })} />
        <Item icon="sparkle" label="Branding & logo" on={is('branding')} invalid={!!errors['brand.logo']} onClick={() => onSelect({ type: 'branding' })} />
        <Item icon="eye" label="Watermark" hint={t.watermark.kind === 'none' ? 'Off' : t.watermark.kind === 'logo' ? 'Logo' : 'Text'} on={is('watermark')} invalid={!!errors['watermark.text']} onClick={() => onSelect({ type: 'watermark' })} />
      </Group>
      {freeBlocks(t).length > 0 && (
        <Group title="Placed freely" hint="Dragged on the page">
          <div className={s.place} aria-label="Placed freely on the page">
            {freeBlocks(t).map((b) => <Row key={b.id} b={b} x={x} />)}
          </div>
        </Group>
      )}
      <Group title="Header" hint={t.header.repeat ? 'Every page' : 'First page'} onTitle={() => onSelect({ type: 'header' })} on={is('header')}>
        <Place slot="headerLeft" label="Left" x={x} />
        <Place slot="headerCenter" label="Centre" x={x} />
        <Place slot="headerRight" label="Right" x={x} />
        <Place slot="headerBand" label="Full width" x={x} />
      </Group>
      <Group title="Body">
        <Place slot="bodyBefore" label="Before the table · first page" x={x} />
        <Item icon="columns" label="Table & grouping" hint={{ merge: 'Merged', heading: 'Headings', repeat: 'Repeated' }[t.grouping.style]} on={is('table')} onClick={() => onSelect({ type: 'table' })} />
        <Place slot="bodyAfter" label="After the table · last page" x={x} />
      </Group>
      <Group title="Footer" hint="Every page">
        <Place slot="footerBand" label="Full width" x={x} />
        <Place slot="footerLeft" label="Left" x={x} />
        <Place slot="footerCenter" label="Centre" x={x} />
        <Place slot="footerRight" label="Right" x={x} />
      </Group>
      <Group title="Not shown">
        <Place slot="hidden" x={x} />
      </Group>
    </nav>
  );
}
