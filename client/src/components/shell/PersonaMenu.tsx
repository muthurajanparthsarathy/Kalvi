'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { MenuItem, MenuLabel, useToast } from '@/components/ui';

type Persona = { key: string; label: string; hint: string; available: boolean };

/** Dev-only persona switcher rendered inside the user menu (server hard-disables it in production). */
export function PersonaMenu({ close, dark }: { close: () => void; dark?: boolean }) {
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { data } = useQuery({ queryKey: ['dev', 'personas'], queryFn: () => api.get<{ personas: Persona[] }>('/dev/personas'), staleTime: Infinity });
  const switchTo = useMutation({
    mutationFn: (key: string) => api.post<{ redirect: string }>('/dev/persona', { key }),
    onSuccess: (r, key) => {
      qc.clear();
      close();
      toast({ message: `Switched to ${data?.personas.find((p) => p.key === key)?.label ?? key}`, tone: 'info' });
      router.replace(r.redirect);
      router.refresh();
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  if (!data?.personas.length) return null;
  return (
    <>
      <MenuLabel dark={dark}>Switch persona · dev only</MenuLabel>
      {data.personas.map((p) => (
        <MenuItem key={p.key} dark={dark} disabled={!p.available || switchTo.isPending} onClick={() => switchTo.mutate(p.key)} hint={p.hint.split(' · ')[0]}>
          {p.label}
        </MenuItem>
      ))}
      <div className={dark ? 'my-1 h-px bg-platform-line' : 'my-1 h-px bg-line'} />
    </>
  );
}
