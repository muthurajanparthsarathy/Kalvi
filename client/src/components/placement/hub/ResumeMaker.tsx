'use client';

/**
 * Placement registration → Your resume (after the four sections): pick a template and it fills in from the
 * registration as it stands — even half done — previewed as the very PDF that downloads.
 */
import { useEffect, useMemo, useState } from 'react';
import { Button, Dialog } from '@/components/ui';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import type { Identity, Profile } from '@/lib/placementHub';
import { RESUME_TEMPLATES, resumeFileName, resumePdf, toResume, type ResumeData, type ResumeTemplate } from '@/lib/resumePdf';

export function ResumeMaker({ profile, identity, college, gpaScale, percent }: { profile: Profile; identity: Identity; college: string; gpaScale: number; percent: number }) {
  const [open, setOpen] = useState<ResumeTemplate | null>(null);
  const data = useMemo(() => toResume(profile, identity, college, gpaScale), [profile, identity, college, gpaScale]);
  return (
    <section aria-labelledby="reg-resume-title" className="flex flex-col gap-4 rounded-14 border border-hairline bg-white p-5 max-[600px]:p-4">
      <div className="flex flex-col gap-1">
        <h2 id="reg-resume-title" className="flex items-center gap-2 text-15 font-semibold text-ink">
          <Icon name="file" size={16} className="text-accent" />
          Your resume
        </h2>
        <p className="text-13 text-ink-3">Pick a template — it fills in from your registration. Preview it and download it as a PDF.</p>
      </div>
      <ul className="grid grid-cols-3 gap-3 max-[900px]:grid-cols-1">
        {RESUME_TEMPLATES.map((t) => (
          <li key={t.key}>
            <button
              type="button"
              onClick={() => setOpen(t.key)}
              className="group flex w-full flex-col gap-3 rounded-12 border border-line bg-subtle p-3 text-left transition-all hover:-translate-y-0.5 hover:border-accent hover:bg-white hover:shadow-sm"
            >
              <ResumeThumb t={t.key} />
              <span className="flex flex-col gap-0.5 px-0.5">
                <b className="text-13 font-semibold text-ink">{t.name}</b>
                <span className="text-12 text-ink-3">{t.hint}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 px-0.5 text-12 font-medium text-link group-hover:underline">
                <Icon name="eye" size={13} />
                Preview & download
              </span>
            </button>
          </li>
        ))}
      </ul>
      {percent < 60 && (
        <p className="text-12 text-ink-3">
          Your registration is {percent}% filled in — add your projects, internships, skills and certificates and they show on your resume too.
        </p>
      )}
      {open && <ResumeDialog data={data} template={open} onTemplate={setOpen} onClose={() => setOpen(null)} />}
    </section>
  );
}

function ResumeDialog({ data, template, onTemplate, onClose }: { data: ResumeData; template: ResumeTemplate; onTemplate: (t: ResumeTemplate) => void; onClose: () => void }) {
  // The preview is the PDF itself.
  const [url, setUrl] = useState('');
  useEffect(() => {
    const u = URL.createObjectURL(resumePdf(template, data).output('blob'));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [template, data]);
  return (
    <Dialog
      open
      onClose={onClose}
      width={1040}
      title="Your resume"
      description="Filled in from your placement registration. Change your registration and the resume follows."
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button variant="primary" icon="download" onClick={() => resumePdf(template, data).save(resumeFileName(data))}>
            Download PDF
          </Button>
        </>
      }
    >
      <div className="flex gap-4 max-[800px]:flex-col">
        <div role="radiogroup" aria-label="Template" className="flex w-[210px] shrink-0 flex-col gap-2 max-[800px]:w-full max-[800px]:flex-row max-[800px]:overflow-x-auto">
          {RESUME_TEMPLATES.map((t) => (
            <button
              key={t.key}
              type="button"
              role="radio"
              aria-checked={template === t.key}
              onClick={() => onTemplate(t.key)}
              className={cx('flex flex-col gap-2 rounded-10 border p-2.5 text-left transition-colors max-[800px]:min-w-[150px]', template === t.key ? 'border-accent bg-accent-row' : 'border-line bg-white hover:border-check')}
            >
              <ResumeThumb t={t.key} small />
              <b className={cx('text-12 font-semibold', template === t.key ? 'text-accent-ink' : 'text-ink')}>{t.name}</b>
            </button>
          ))}
        </div>
        {url ? <iframe src={`${url}#toolbar=0&navpanes=0&view=FitH`} title="Resume preview" className="h-[calc(68*var(--vh))] min-h-[420px] min-w-0 flex-1 rounded-10 border border-line bg-subtle" /> : <div className="h-[calc(68*var(--vh))] flex-1 animate-pulse rounded-10 bg-subtle" />}
      </div>
    </Dialog>
  );
}

/** A small picture of the template's layout. */
export function ResumeThumb({ t, small }: { t: ResumeTemplate; small?: boolean }) {
  const line = (w: string, c = 'bg-[#D9DBDF]') => <span className={cx('block h-[3px] rounded-full', c)} style={{ width: w }} />;
  const block = (
    <span className="flex flex-col gap-[3px]">
      {line('92%')}
      {line('78%')}
      {line('85%')}
    </span>
  );
  return (
    <span className={cx('flex overflow-hidden rounded-7 border border-line bg-white shadow-[0_1px_2px_rgba(0,0,0,.04)]', small ? 'h-[84px]' : 'h-[132px]')}>
      {t === 'modern' && (
        <span className="flex w-[34%] flex-col gap-[4px] bg-[#1D5D52] p-2">
          {line('70%', 'bg-white')}
          {line('50%', 'bg-[#8FB8AE]')}
          <span className="mt-1.5" />
          {line('60%', 'bg-[#8FB8AE]')}
          {line('80%', 'bg-[#5E9488]')}
          {line('70%', 'bg-[#5E9488]')}
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        {t === 'compact' && (
          <span className="flex flex-col gap-[3px] bg-[#17181B] px-2 py-1.5">
            {line('45%', 'bg-white')}
            {line('70%', 'bg-[#6B6F76]')}
          </span>
        )}
        <span className={cx('flex flex-col gap-[5px] p-2', t === 'classic' && 'items-center')}>
          {t === 'classic' && (
            <>
              {line('42%', 'bg-[#17181B]')}
              {line('64%')}
              <span className="h-px w-full bg-[#17181B]" />
            </>
          )}
          {[0, 1, 2].map((i) => (
            <span key={i} className="flex w-full flex-col gap-[3px]">
              {line(t === 'compact' ? '22%' : '30%', t === 'modern' ? 'bg-[#1D5D52]' : t === 'compact' ? 'bg-[#B5602A]' : 'bg-[#3B3E44]')}
              {block}
            </span>
          ))}
        </span>
      </span>
    </span>
  );
}
