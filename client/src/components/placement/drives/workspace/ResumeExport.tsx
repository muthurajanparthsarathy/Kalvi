'use client';

/**
 * All candidates → Download resumes: the ticked students' resumes, all in one template so the company gets them in
 * the same design — one PDF each (roll number and name), in a folder named after the drive, downloaded as one ZIP.
 * Made in the browser from each student's placement registration. One student (the row's ⋯ → Download resume): just
 * their PDF, no ZIP.
 */
import { zipSync } from 'fflate';
import { useState } from 'react';
import { Button, Checkbox, Dialog, Notice, useToast } from '@/components/ui';
import { ResumeThumb } from '@/components/placement/hub/ResumeMaker';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import type { Identity, Profile } from '@/lib/placementHub';
import type { Candidate } from '@/lib/placementDrives';
import { RESUME_TEMPLATES, resumePdf, toResume, type ResumeTemplate } from '@/lib/resumePdf';
import { useMe } from '@/lib/session';

type Resp = { drive: { company: string; code: string }; gpaScale: number; items: Array<{ userId: string; roll: string | null; registered: boolean; identity: Identity; profile: Profile }> };
/** A name safe for files and folders on every system. */
const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();

export function ResumeExport({ driveId, picked, onClose }: { driveId: string; picked: Candidate[]; onClose: () => void }) {
  const toast = useToast();
  const { data: me } = useMe();
  const [template, setTemplate] = useState<ResumeTemplate>('classic');
  // The students who accepted and are approved — the ones sent to the company (on by default when others are ticked too).
  const ready = picked.filter((x) => x.response === 'ACCEPTED' && x.staffStatus === 'APPROVED');
  const [onlyReady, setOnlyReady] = useState(ready.length > 0);
  const chosen = onlyReady ? ready : picked;
  const [busy, setBusy] = useState<string | null>(null);
  const single = picked.length === 1;

  const download = async () => {
    if (!chosen.length) return;
    try {
      setBusy('Getting their registrations…');
      const r = await api.post<Resp>(`/placement/drives/${driveId}/resumes`, { userIds: chosen.map((x) => x.userId) });
      if (single) {
        const it = r.items[0];
        if (!it) throw new Error('This student isn’t in your reach');
        const data = toResume(it.profile, it.identity, me?.college?.name ?? '', r.gpaScale);
        const file = `${safe([it.roll, data.name].filter(Boolean).join(' '))}.pdf`;
        resumePdf(template, data).save(file);
        toast({ message: `${file} downloaded${it.registered ? '' : ' — no registration yet, so account details only'}` });
        onClose();
        return;
      }
      const folder = safe(`${r.drive.company} ${r.drive.code} Resumes`);
      const files: Record<string, Uint8Array> = {};
      let i = 0;
      for (const it of r.items) {
        setBusy(`Making resume ${++i} of ${r.items.length}…`);
        const data = toResume(it.profile, it.identity, me?.college?.name ?? '', r.gpaScale);
        let name = `${folder}/${safe([it.roll, data.name].filter(Boolean).join(' '))}.pdf`;
        for (let n = 2; files[name]; n++) name = `${folder}/${safe([it.roll, data.name].filter(Boolean).join(' '))} (${n}).pdf`;
        files[name] = new Uint8Array(resumePdf(template, data).output('arraybuffer'));
        // Let the page breathe between resumes (long lists stay responsive).
        await new Promise((res) => setTimeout(res, 0));
      }
      setBusy('Zipping…');
      const zip = zipSync(files, { level: 0 });
      const url = URL.createObjectURL(new Blob([zip], { type: 'application/zip' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${folder}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      const missing = r.items.filter((x) => !x.registered).length;
      const skipped = chosen.length - r.items.length;
      toast({ message: `${fmt.plural(r.items.length, 'resume', 'resumes')} downloaded — ${folder}.zip${missing ? ` · ${missing} without a registration (account details only)` : ''}${skipped ? ` · ${skipped} not in your reach` : ''}` });
      onClose();
    } catch (e) {
      toast({ message: e instanceof ApiError ? e.message : (e as Error).message, tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog
      open
      onClose={() => !busy && onClose()}
      width={620}
      title={single ? `Download ${picked[0]!.name}’s resume` : 'Download resumes'}
      description={single ? 'Their resume as a PDF, made from their placement registration.' : 'One PDF per student, all in the same design for the company — in a folder named after this drive, downloaded as a ZIP.'}
      footer={
        <>
          {busy && <span className="mr-auto text-12 text-ink-3">{busy}</span>}
          <Button onClick={onClose} disabled={!!busy}>
            Cancel
          </Button>
          <Button variant="primary" icon="download" loading={!!busy} disabled={!chosen.length} onClick={() => void download()}>
            {single ? 'Download PDF' : `Download ${fmt.plural(chosen.length, 'resume', 'resumes')}`}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-1.5">
        <span className="text-125 font-medium text-[#2B2D31]">Template</span>
        <div role="radiogroup" aria-label="Template" className="grid grid-cols-3 gap-2 max-[560px]:grid-cols-1">
          {RESUME_TEMPLATES.map((t) => (
            <button
              key={t.key}
              type="button"
              role="radio"
              aria-checked={template === t.key}
              onClick={() => setTemplate(t.key)}
              title={t.hint}
              className={cx('flex flex-col gap-2 rounded-10 border p-2.5 text-left transition-colors', template === t.key ? 'border-accent bg-accent-row' : 'border-line bg-white hover:border-check')}
            >
              <ResumeThumb t={t.key} small />
              <b className={cx('text-12 font-semibold', template === t.key ? 'text-accent-ink' : 'text-ink')}>{t.name}</b>
            </button>
          ))}
        </div>
      </div>
      {ready.length > 0 && ready.length < picked.length && (
        <label className="flex cursor-pointer items-center gap-2 text-13">
          <Checkbox label="Only accepted and approved" checked={onlyReady} onChange={setOnlyReady} />
          Only the {fmt.int(ready.length)} who accepted and are approved
          <span className="text-ink-3">· {fmt.int(picked.length - ready.length)} other ticked</span>
        </label>
      )}
      {!ready.length && (
        <Notice tone="info">
          {single ? `${picked[0]!.name} hasn’t accepted and been approved yet — the resume is made from the registration as it stands.` : 'None of the ticked students has accepted and been approved yet — their resumes are made from their registrations as they stand.'}
        </Notice>
      )}
      <span className="text-12 text-ink-3">
        {single ? 'Named by roll number and name.' : `${fmt.plural(chosen.length, 'student', 'students')} · each PDF is named by roll number and name.`} Aadhaar, PAN and date of birth are never on a resume.
      </span>
    </Dialog>
  );
}
