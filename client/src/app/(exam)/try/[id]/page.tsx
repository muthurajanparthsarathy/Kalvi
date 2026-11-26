'use client';

import { useParams } from 'next/navigation';
import { TryIt } from '@/components/lms/TryIt';

/** Try it yourself: a Notion page's code snippet in its own window, to change and run (lib/tryit.ts). */
export default function TryItPage() {
  const { id } = useParams<{ id: string }>();
  return <TryIt id={id} />;
}
