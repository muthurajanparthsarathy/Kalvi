'use client';

import { useParams } from 'next/navigation';
import { ExamAnswer } from '@/components/lms/Answering';

/** Answering the exercise, in its own window: its try starts (or carries on), and the questions take the window. */
export default function ExamAnswerPage() {
  const { aid } = useParams<{ aid: string }>();
  return <ExamAnswer activityId={aid} />;
}
