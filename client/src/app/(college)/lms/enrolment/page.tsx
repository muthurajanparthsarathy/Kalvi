import { redirect } from 'next/navigation';

/** Enrolling is on each course now (LMS → Courses → Enrol) — the old address goes there. */
export default function OldLmsEnrolmentPage() {
  redirect('/lms/courses');
}
