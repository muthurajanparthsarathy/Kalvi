'use client';

/** Add drive — one compact page with live eligibility; saving evaluates the approved pool; the cell then mails the students it chooses. ?company= (Companies → Add drive) fixes the company. */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { useToast } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { DriveForm } from '@/components/placement/drives/DriveForm';

function NewDrive() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const toast = useToast();
  const companyId = params.get('company') ?? undefined;
  // Added from a company (Companies → Add drive): the company is fixed, and the way back leads to it.
  const companies = useQuery({ queryKey: ['placement', 'companies', 'options'], queryFn: () => api.get<Array<{ id: string; name: string }>>('/placement/companies/options'), staleTime: 30_000, enabled: !!companyId });
  const company = companyId ? companies.data?.find((x) => x.id === companyId) : undefined;
  return (
    // Pinned to the window: only the form scrolls, the side panel stays put.
    <div className="flex h-[calc(var(--app-h)-18px)] flex-col max-[900px]:h-[calc(var(--app-h)-48px)]">
      <PageBar
        crumbs={
          company
            ? [{ label: 'Placement', href: '/placement' }, { label: 'Companies', href: '/placement/companies' }, { label: company.name, href: `/placement/companies/${company.id}` }, 'Add drive']
            : [{ label: 'Placement', href: '/placement' }, { label: 'Drives', href: '/placement/drives' }, 'Add drive']
        }
      />
      <div className="flex min-h-0 flex-1 flex-col">
        <DriveForm
          defaultCompanyId={companyId}
          lockCompany={!!companyId}
          onCancel={() => router.push(companyId ? `/placement/companies/${companyId}` : '/placement/drives')}
          onSaved={(r) => {
            void qc.invalidateQueries({ queryKey: ['placement', 'drives'] });
            void qc.invalidateQueries({ queryKey: ['placement', 'companies'] });
            toast({ message: `${r.drive.company} drive created · ${r.result.eligible} eligible` });
            router.push(`/placement/drives/${r.drive.id}?tab=candidates`);
          }}
        />
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense>
      <NewDrive />
    </Suspense>
  );
}
