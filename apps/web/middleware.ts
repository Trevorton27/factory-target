import { NextResponse, type NextRequest } from 'next/server';
import { getSessionCookie } from 'better-auth/cookies';

// Define public routes that don't require authentication
const publicRoutes = [
  /^\/$/,
  /^\/sign-in(\/.*)?$/,
  /^\/sign-up(\/.*)?$/,
  /^\/learn(\/.*)?$/,
  /^\/api\/auth(\/.*)?$/,
  /^\/api\/tasks(\/.*)?$/,
  /^\/api\/eval(\/.*)?$/,
  /^\/api\/variants(\/.*)?$/,
  /^\/api\/webhook(\/.*)?$/,
];

export function isPublicRoute(pathname: string) {
  return publicRoutes.some((route) => route.test(pathname));
}

// Optimistic check: only looks for the session cookie. Route handlers
// still validate the session itself via getSessionUserId().
export default function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (isPublicRoute(pathname) || getSessionCookie(request)) {
    return NextResponse.next();
  }

  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return NextResponse.redirect(new URL('/sign-in', request.url));
}

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    // Always run for API routes
    '/(api|trpc)(.*)',
  ],
};
