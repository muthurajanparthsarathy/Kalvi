'use client';

import { useParams } from 'next/navigation';
import { Composer } from '../Composer';

export default function EditDraft() {
  const { id } = useParams<{ id: string }>();
  return <Composer id={id} />;
}
