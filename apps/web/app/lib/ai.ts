// apps/web/app/lib/ai.ts
// The one place model calls are configured. Every call goes through Vercel AI
// Gateway and names a virtual model alias; which real model sits behind each
// alias is changed in the Gateway, not here and not in env vars.
import Anthropic from "@anthropic-ai/sdk";
import { getVercelOidcToken } from "@vercel/oidc";

export const GATEWAY_BASE_URL = "https://ai-gateway.vercel.sh";

export const MODELS = {
  fast: "vmc/tutor-fast",
  smart: "vmc/tutor-smart",
} as const;

export type ModelTier = keyof typeof MODELS;

/**
 * A Gateway client for the current request. Call it inside the handler, not at
 * module load: on Vercel the OIDC token comes from the request context and
 * rotates in under an hour.
 *
 * Local development sets AI_GATEWAY_API_KEY. apiKey/authToken are always passed
 * explicitly so the SDK never falls back to ANTHROPIC_API_KEY from the env.
 */
export async function getAnthropic(): Promise<Anthropic> {
  const key = process.env.AI_GATEWAY_API_KEY;
  if (key) {
    return new Anthropic({ baseURL: GATEWAY_BASE_URL, apiKey: key, authToken: null });
  }
  const token = await getVercelOidcToken();
  return new Anthropic({ baseURL: GATEWAY_BASE_URL, apiKey: null, authToken: token });
}
