import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const getVercelOidcToken = vi.fn<() => Promise<string>>();
vi.mock('@vercel/oidc', () => ({ getVercelOidcToken }));

const { getAnthropic, MODELS, GATEWAY_BASE_URL } = await import('./ai');

const ENV_KEYS = ['AI_GATEWAY_API_KEY', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL'] as const;
const saved: Partial<Record<(typeof ENV_KEYS)[number], string>> = {};

beforeEach(() => {
  for (const k of ENV_KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  getVercelOidcToken.mockReset();
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe('MODELS', () => {
  it('maps the two tiers to fixed AI Gateway virtual model aliases', () => {
    expect(MODELS).toEqual({ fast: 'vmc/tutor-fast', smart: 'vmc/tutor-smart' });
    expect(GATEWAY_BASE_URL).toBe('https://ai-gateway.vercel.sh');
  });
});

describe('getAnthropic with AI_GATEWAY_API_KEY set', () => {
  it('sends the gateway key, not an OIDC token, to the gateway base URL', async () => {
    process.env.AI_GATEWAY_API_KEY = 'gw-key';
    const client = await getAnthropic();
    expect(client.baseURL).toBe('https://ai-gateway.vercel.sh');
    expect(client.apiKey).toBe('gw-key');
    expect(client.authToken).toBeNull();
    expect(getVercelOidcToken).not.toHaveBeenCalled();
  });
});

describe('getAnthropic without AI_GATEWAY_API_KEY', () => {
  it('uses the OIDC token as a bearer token and ignores ANTHROPIC_API_KEY and ANTHROPIC_BASE_URL', async () => {
    process.env.ANTHROPIC_API_KEY = 'sk-ant-should-not-be-sent';
    process.env.ANTHROPIC_BASE_URL = 'https://api.anthropic.com';
    getVercelOidcToken.mockResolvedValue('oidc-1');
    const client = await getAnthropic();
    expect(client.baseURL).toBe('https://ai-gateway.vercel.sh');
    expect(client.authToken).toBe('oidc-1');
    expect(client.apiKey).toBeNull();
  });

  it('reads a fresh token on every call, since the OIDC token rotates', async () => {
    getVercelOidcToken.mockResolvedValueOnce('oidc-1').mockResolvedValueOnce('oidc-2');
    expect((await getAnthropic()).authToken).toBe('oidc-1');
    expect((await getAnthropic()).authToken).toBe('oidc-2');
    expect(getVercelOidcToken).toHaveBeenCalledTimes(2);
  });

  it('propagates a token error instead of building an unauthenticated client', async () => {
    getVercelOidcToken.mockRejectedValue(new Error('no OIDC token in request context'));
    await expect(getAnthropic()).rejects.toThrow('no OIDC token in request context');
  });
});
