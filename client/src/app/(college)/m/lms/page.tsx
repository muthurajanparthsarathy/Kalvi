import { redirect } from 'next/navigation';

/** LMS has its own pages now (/lms) — the old placeholder address goes there. */
export default function OldLmsPage() {
  redirect('/lms');
}
