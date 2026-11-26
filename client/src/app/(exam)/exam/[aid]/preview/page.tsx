'use client';

import { useParams } from 'next/navigation';
import { ExamAnswer } from '@/components/lms/Answering';

/** Staff sitting the exercise themselves, on the students' own screens: nothing is started, saved or marked. */
export default function ExamPreviewPage() {
  const { aid } = useParams<{ aid: string }>();
  return <ExamAnswer activityId={aid} preview />;
}
