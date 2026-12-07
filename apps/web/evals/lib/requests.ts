import { NextRequest } from 'next/server';

/** A JSON POST to an LMS service-token route, as the LMS would send it. */
export function serviceRequest(path: string, token: string, body: unknown): NextRequest {
  return new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-LMS-Service-Token': token },
    body: JSON.stringify(body),
  });
}
