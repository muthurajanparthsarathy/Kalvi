/** Report settings checks, shared by the settings page and the print preview's "Make this the college default". */
import type { ReportSettings, ReportTemplate } from '../template';
import type { Selection } from './Outline';

/** Plain-English problems, keyed by where they are: block.<id>.name, watermark.text, signer.<i>.label … */
export function validate(t: ReportTemplate, st: ReportSettings): Record<string, string> {
  const e: Record<string, string> = {};
  for (const b of t.blocks) {
    if (!b.name.trim()) e[`block.${b.id}.name`] = 'Give the block a name';
    else if (b.name.length > 40) e[`block.${b.id}.name`] = 'Keep block names to 40 characters';
    if (b.kind === 'text' && b.slot !== 'hidden' && !b.text.trim()) e[`block.${b.id}.text`] = 'Add some text, or hide this block';
    else if (b.text.length > 300) e[`block.${b.id}.text`] = 'Keep a text block to 300 characters';
  }
  // Logos must still be in the library (someone may have removed one).
  const known = (ref: string) => ref === 'college' || ref === 'initials' || st.logos.library.some((l) => l.id === ref);
  if (!known(t.brand.logo)) e['brand.logo'] = 'That logo isn’t in the library any more — pick another';
  for (const b of t.blocks) if (b.kind === 'logo' && b.image && !known(b.image)) e[`block.${b.id}.image`] = 'That logo isn’t in the library any more — pick another';
  if (t.blocks.filter((b) => b.kind === 'logo').length > st.limits.logoBlocks) e['blocks.logo'] = `Up to ${st.limits.logoBlocks} logo blocks`;
  if (t.watermark.kind === 'text' && !t.watermark.text.trim()) e['watermark.text'] = 'Add the watermark text, or turn the watermark off';
  else if (t.watermark.text.length > 40) e['watermark.text'] = 'Keep the watermark to 40 characters';
  t.signature.signers.forEach((x, i) => {
    if (x.label.length > 60) e[`signer.${i}.label`] = 'Keep captions to 60 characters';
    if (x.name.length > 60) e[`signer.${i}.name`] = 'Keep names to 60 characters';
  });
  return e;
}
/** Server paths ("blocks.3.text", "signature.signers.1.label") → our keys. */
export function fromServer(fe: Record<string, string>, t: ReportTemplate): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [path, msg] of Object.entries(fe)) {
    const block = /^blocks\.(\d+)\.(\w+)/.exec(path);
    const signer = /^signature\.signers\.(\d+)\.(\w+)/.exec(path);
    if (block) out[`block.${t.blocks[Number(block[1])]?.id}.${block[2] === 'text' || block[2] === 'image' ? block[2] : 'name'}`] = msg;
    else if (signer) out[`signer.${signer[1]}.${signer[2]}`] = msg;
    else out[path] = msg;
  }
  return out;
}
/** Where a problem is: what to select, and which field to focus. */
export function locate(key: string, t: ReportTemplate): { sel: Selection; field: string } {
  if (key.startsWith('block.')) return { sel: { type: 'block', id: key.split('.')[1]! }, field: key.endsWith('.text') ? 'rs-block-text' : key.endsWith('.image') ? 'rs-block-image' : 'rs-block-name' };
  if (key.startsWith('signer.')) {
    const sign = t.blocks.find((b) => b.kind === 'signature');
    return { sel: sign ? { type: 'block', id: sign.id } : { type: 'page' }, field: `rs-${key.replace(/\./g, '-')}` };
  }
  if (key.startsWith('watermark')) return { sel: { type: 'watermark' }, field: 'rs-watermark-text' };
  return { sel: { type: 'branding' }, field: 'rs-logo' };
}
