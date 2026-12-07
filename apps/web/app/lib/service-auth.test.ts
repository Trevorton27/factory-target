import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

// verifyServiceToken reads TUTOR_SERVICE_TOKENS when ./auth loads, so set it first.
process.env.TUTOR_SERVICE_TOKENS = 'good-token';

// Spy on the real check so one test can make it throw a non-401 error.
const h = vi.hoisted(() => ({
  verifyServiceToken: vi.fn(),
  real: undefined as unknown as typeof import('./auth').verifyServiceToken,
}));
vi.mock('./auth', async (importOriginal) => {
  h.real = (await importOriginal<typeof import('./auth')>()).verifyServiceToken;
  return { verifyServiceToken: h.verifyServiceToken };
});

const { serviceTokenError } = await import('./service-auth');
const { verifyServiceToken } = h;
const real = (r: NextRequest) => h.real(r);

const req = (token?: string) =>
  new NextRequest('http://localhost/api/v1/tools/make_quiz', {
    method: 'POST',
    headers: token ? { 'X-LMS-Service-Token': token } : {},
  });

beforeEach(() => {
  verifyServiceToken.mockImplementation(real);
});

describe('serviceTokenError', () => {
  it('returns null for a valid token', () => {
    expect(serviceTokenError(req('good-token'))).toBeNull();
  });

  it.each([
    ['no header', undefined],
    ['a wrong token', 'bad-token'],
  ])('returns a JSON 401 for %s', async (_name, token) => {
    const res = serviceTokenError(req(token));
    expect(res?.status).toBe(401);
    expect(await res?.json()).toEqual({ error: 'Unauthorized' });
  });

  it('rethrows errors that are not a 401', () => {
    verifyServiceToken.mockImplementation(() => {
      throw new Error('boom');
    });
    expect(() => serviceTokenError(req('good-token'))).toThrow('boom');
  });
});
