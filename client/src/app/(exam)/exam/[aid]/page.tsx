'use client';

import { useParams } from 'next/navigation';
import { ExamIntro } from '@/components/lms/Answering';

/** An exercise's instructions, in its own window (opened from a list's Start): what it is, its rules, Start. */
export default function ExamIntroPage() {
  const { aid } = useParams<{ aid: string }>();
  return <ExamIntro activityId={aid} />;
}
