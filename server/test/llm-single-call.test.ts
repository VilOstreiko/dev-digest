import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { LLMProvider } from '@devdigest/shared';
import { OpenAIProvider } from '../src/adapters/llm/openai.js';
import { AnthropicProvider } from '../src/adapters/llm/anthropic.js';

interface Reply {
  status: number;
  body: unknown;
  truncated?: boolean;
  cutCleanly?: boolean;
}

const Out = z.object({ ok: z.boolean() });

const busy: Reply = { status: 503, body: { error: { message: 'busy' } } };

const openaiAnswer = (content: string): Reply => ({
  status: 200,
  body: {
    id: 'c1',
    object: 'chat.completion',
    model: 'gpt-4.1',
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 10, completion_tokens: 5 },
  },
});

const anthropicAnswer = (input: unknown): Reply => ({
  status: 200,
  body: {
    id: 'm1',
    type: 'message',
    role: 'assistant',
    model: 'claude-sonnet-4-6',
    content: [{ type: 'tool_use', id: 't1', name: 'Out', input }],
    stop_reason: 'tool_use',
    usage: { input_tokens: 10, output_tokens: 5 },
  },
});

let server: Server | undefined;

async function serve(replies: Reply[]) {
  const requests: string[] = [];
  server = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      requests.push(req.url ?? '');
      const reply = replies[Math.min(requests.length, replies.length) - 1]!;
      const body = JSON.stringify(reply.body);
      if (reply.truncated) {
        res.writeHead(reply.status, {
          'content-type': 'application/json',
          'content-length': String(Buffer.byteLength(body)),
        });
        res.write(body.slice(0, Math.floor(body.length / 2)), () => res.socket?.destroy());
        return;
      }
      if (reply.cutCleanly) {
        res.useChunkedEncodingByDefault = false;
        res.writeHead(reply.status, {
          'content-type': 'application/json',
          connection: 'close',
        });
        res.end(body.slice(0, Math.floor(body.length / 2)));
        return;
      }
      res.writeHead(reply.status, { 'content-type': 'application/json' });
      res.end(body);
    });
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, requests };
}

afterEach(async () => {
  vi.unstubAllEnvs();
  server?.closeAllConnections();
  await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)));
  server = undefined;
});

const providers = [
  {
    name: 'OpenAI',
    env: 'OPENAI_BASE_URL',
    suffix: '/v1',
    model: 'gpt-4.1',
    build: (): LLMProvider => new OpenAIProvider('test-key'),
    valid: openaiAnswer('{"ok":true}'),
    invalid: openaiAnswer('not json'),
  },
  {
    name: 'Anthropic',
    env: 'ANTHROPIC_BASE_URL',
    suffix: '',
    model: 'claude-sonnet-4-6',
    build: (): LLMProvider => new AnthropicProvider('test-key'),
    valid: anthropicAnswer({ ok: true }),
    invalid: anthropicAnswer({ ok: 'nope' }),
  },
];

describe.each(providers)('$name single-call mode', (provider) => {
  const call = async (replies: Reply[], transportRetries = 2) => {
    const { url, requests } = await serve(replies);
    vi.stubEnv(provider.env, `${url}${provider.suffix}`);
    const attempts: number[] = [];
    const usage: { tokensIn: number; tokensOut: number }[] = [];
    const result = provider.build().completeStructured({
      model: provider.model,
      schema: Out,
      schemaName: 'Out',
      messages: [{ role: 'user', content: 'hi' }],
      maxRetries: 0,
      transportRetries,
      timeoutMs: 10_000,
      onAttempt: (n) => void attempts.push(n),
      onUsage: (u) => void usage.push(u),
    });
    return { result, requests, attempts, usage };
  };

  it('repeats only the request that got no answer', async () => {
    const { result, requests, attempts, usage } = await call([busy, provider.valid]);

    await expect(result).resolves.toMatchObject({ data: { ok: true } });
    expect(requests).toHaveLength(2);
    expect(attempts).toEqual([1, 2]);
    expect(usage).toEqual([expect.objectContaining({ tokensIn: 10, tokensOut: 5 })]);
  });

  it('repeats the request when the connection drops while the answer is read', async () => {
    const { result, requests, attempts, usage } = await call([
      { ...provider.valid, truncated: true },
      provider.valid,
    ]);

    await expect(result).resolves.toMatchObject({ data: { ok: true } });
    expect(requests).toHaveLength(2);
    expect(requests[1]).toBe(requests[0]);
    expect(attempts).toEqual([1, 2]);
    expect(usage).toEqual([expect.objectContaining({ tokensIn: 10, tokensOut: 5 })]);
  });

  it('repeats the request when the connection closes cleanly in the middle of the answer', async () => {
    const { result, requests, attempts, usage } = await call([
      { ...provider.valid, cutCleanly: true },
      provider.valid,
    ]);

    await expect(result).resolves.toMatchObject({ data: { ok: true } });
    expect(requests).toHaveLength(2);
    expect(attempts).toEqual([1, 2]);
    expect(usage).toEqual([expect.objectContaining({ tokensIn: 10, tokensOut: 5 })]);
  });

  it('fails as a network error when every answer arrives cut off', async () => {
    const { result, requests, usage } = await call([{ ...provider.valid, cutCleanly: true }], 1);

    await expect(result).rejects.toMatchObject({ name: 'LlmTransportError', kind: 'network' });
    expect(requests).toHaveLength(2);
    expect(usage).toEqual([]);
  });

  it('fails on an answer outside the schema without asking again', async () => {
    const { result, requests, usage } = await call([provider.invalid, provider.valid]);

    await expect(result).rejects.toThrow();
    expect(requests).toHaveLength(1);
    expect(usage).toEqual([expect.objectContaining({ tokensIn: 10, tokensOut: 5 })]);
  });

  it('does not repeat a rejected request', async () => {
    const { result, requests } = await call([
      { status: 400, body: { error: { message: 'bad request' } } },
      provider.valid,
    ]);

    await expect(result).rejects.toMatchObject({ name: 'LlmTransportError', kind: 'rejected' });
    expect(requests).toHaveLength(1);
  });
});
