import { redirect } from 'next/navigation';

/** Terminology was removed from Settings (2026-10-10, user's request); old links land on Dynamic fields. */
export default function Page() {
  redirect('/fields');
}
