'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ErrorState, SkeletonLines } from '@/components/ui';
import { Editor } from '@/components/studio/Editor';
import { useProject } from '@/lib/studio';

/** One animation project in the editor. */
export default function StudioEditorPage() {
  const { courseId, animationId } = useParams<{ courseId: string; animationId: string }>();
  const q = useProject(animationId);
  if (q.isLoading) return <div className="mx-auto max-w-[960px] p-10"><SkeletonLines rows={10} /></div>;
  if (q.error || !q.data)
    return (
      <div className="p-10">
        <ErrorState title="This animation can’t open" message={(q.error as Error | null)?.message ?? 'Not found'} />
        <p className="text-center text-13"><Link href={`/studio/${courseId}`} className="text-accent hover:underline">Back to the course’s animations</Link></p>
      </div>
    );
  // Keyed by project, so switching projects starts a fresh editor state.
  return <Editor key={q.data.project.id} data={q.data} />;
}
