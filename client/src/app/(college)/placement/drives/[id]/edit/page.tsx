/** Old links: a drive is now edited in a side panel on its own page. */
import { redirect } from 'next/navigation';

export default async function EditDrive({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ step?: string }> }) {
  const [{ id }, { step }] = await Promise.all([params, searchParams]);
  redirect(`/placement/drives/${id}?tab=candidates&edit=${step === '2' || step === '3' ? step : 1}`);
}
