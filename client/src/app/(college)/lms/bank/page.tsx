'use client';

import { Suspense } from 'react';
import { SkeletonLines } from '@/components/ui';
import { QuestionBank } from '@/components/lms/QuestionBank';

/** LMS → Question bank: the college's own MCQ and programming questions, by degree and department (or General). */
export default function LmsQuestionBankPage() {
  return (
    <Suspense fallback={<SkeletonLines rows={10} />}>
      <QuestionBank />
    </Suspense>
  );
}
