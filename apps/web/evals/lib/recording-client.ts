// Wraps the real AI Gateway client so each model call's model, stop reason and
// token usage are recorded. Requests and responses pass through unchanged.
import type Anthropic from '@anthropic-ai/sdk';
import type { CallRecord } from './report';

type Sink = (call: Omit<CallRecord, 'caseId'>) => void;
type Reply = { model: string; stop_reason: string | null; usage: { input_tokens: number; output_tokens: number } };

const toRecord = (m: Reply) => ({
  model: m.model,
  stopReason: m.stop_reason,
  inputTokens: m.usage.input_tokens,
  outputTokens: m.usage.output_tokens,
});

export function recordingClient(client: Anthropic, sink: Sink): Anthropic {
  const messages = client.messages;
  const create = messages.create.bind(messages);
  const stream = messages.stream.bind(messages);

  const wrapped = Object.create(messages) as typeof messages;
  wrapped.create = (async (...args: Parameters<typeof create>) => {
    const reply = (await create(...args)) as unknown as Reply;
    sink(toRecord(reply));
    return reply;
  }) as typeof create;
  wrapped.stream = ((...args: Parameters<typeof stream>) => {
    const s = stream(...args);
    // The route handles stream errors itself; record them here so the eval sees them too.
    s.finalMessage().then(
      (m) => sink(toRecord(m as unknown as Reply)),
      () => sink({ model: String(args[0].model), stopReason: 'error', inputTokens: 0, outputTokens: 0 }),
    );
    return s;
  }) as typeof stream;

  return Object.assign(Object.create(client) as Anthropic, { messages: wrapped });
}
