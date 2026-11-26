'use client';

/** The report logo library's actions (add, rename, remove) for people who manage the college's settings. */
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useConfirm, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { REPORT_SETTINGS_KEY, type ReportSettings } from '../template';
import type { LogoActions } from './Properties';

const TYPES = ['image/png', 'image/jpeg'];

/** `onRemoved` lets the caller repoint anything in its draft that used the removed logo. Undefined when not allowed. */
export function useLogoActions(enabled: boolean, onRemoved?: (id: string) => void): LogoActions | undefined {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  if (!enabled) return undefined;
  return {
    busy,
    error,
    onUpload: async (f) => {
      if (!TYPES.includes(f.type)) return setError('Use a PNG or JPG image — PDFs can’t embed other formats'), null;
      if (f.size > 1024 * 1024) return setError(`That image is ${(f.size / 1024 / 1024).toFixed(1)} MB — keep it under 1 MB`), null;
      setBusy(true);
      setError(undefined);
      try {
        const fd = new FormData();
        fd.append('file', f);
        const res = await api.upload<ReportSettings & { added: string }>('/college/report-settings/logos', fd);
        qc.setQueryData(REPORT_SETTINGS_KEY, res);
        toast({ message: 'Logo added to the library' });
        return res.added;
      } catch (e) {
        setError((e as Error).message);
        return null;
      } finally {
        setBusy(false);
      }
    },
    onRename: async (id, name) => {
      try {
        qc.setQueryData(REPORT_SETTINGS_KEY, await api.patch<ReportSettings>(`/college/report-settings/logos/${id}`, { name }));
      } catch (e) {
        toast({ message: (e as Error).message, tone: 'error' });
      }
    },
    onRemove: async (id) => {
      const name = qc.getQueryData<ReportSettings>(REPORT_SETTINGS_KEY)?.logos.library.find((l) => l.id === id)?.name;
      if (!(await confirm({ title: `Remove ${name ? `“${name}”` : 'this logo'}?`, body: 'It leaves the logo library now — reports that used it show the college logo instead.', action: 'Remove' }))) return;
      setBusy(true);
      try {
        qc.setQueryData(REPORT_SETTINGS_KEY, await api.del<ReportSettings>(`/college/report-settings/logos/${id}`));
        onRemoved?.(id);
        toast({ message: 'Logo removed — anything that used it shows the college logo' });
      } catch (e) {
        toast({ message: (e as Error).message, tone: 'error' });
      } finally {
        setBusy(false);
      }
    },
  };
}

/** A template with every use of a removed logo pointed back to the defaults. */
export const withoutLogo = <T extends { brand: { logo: string }; blocks: Array<{ image: string }> }>(t: T, id: string): T => ({
  ...t,
  brand: { ...t.brand, logo: t.brand.logo === id ? 'college' : t.brand.logo },
  blocks: t.blocks.map((b) => (b.image === id ? { ...b, image: '' } : b)),
});
