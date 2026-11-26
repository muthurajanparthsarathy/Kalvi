import { NextResponse, type NextRequest } from 'next/server';

/**
 * Optimistic auth gate: no session cookie → sign-in. The API still verifies
 * every request; this only avoids flashing protected screens.
 */
const PUBLIC = ['/sign-in', '/accept-invite', '/forgot-password', '/reset-password', '/p/', '/d/', '/landing'];

export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  // The public landing page is available with or without a session.
  if (pathname === '/') return NextResponse.next();
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(p))) return NextResponse.next();
  const has = req.cookies.has('kalvi.session_token') || req.cookies.has('__Secure-kalvi.session_token');
  if (!has) {
    const url = req.nextUrl.clone();
    url.pathname = '/sign-in';
    url.search = pathname === '/' ? '' : `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

// Static files in public/ need no sign-in: pictures, pdf.js's worker (.mjs) and the Python worker (.js, lib/pyodide.ts).
export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:png|svg|ico|jpg|webp|mjs|js|woff2)$).*)'],
};
