import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StructuredRequest, StructuredUsage } from '@devdigest/shared';
import {
  BRIEF_SCHEMA_NAME,
  BRIEF_SCHEMA_TEXT,
  BriefAnswer,
  LlmTransportError,
  OpenRouterProvider,
  sendWithRetries,
} from '../src/index.js';

type Reply = (res: ServerResponse) => void;

const answer = { summary: 'Adds retries.', risks: [], review_focus: [] };

const json =
  (status: number, body: unknown): Reply =>
  (res) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };

const completion = (content: string): Reply =>
  json(200, {
    id: 'c1',
    object: 'chat.completion',
    created: 0,
    model: 'm',
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150, cost: 0.002 },
  });

const valid = completion(JSON.stringify(answer));
const failed = (status: number) => json(status, { error: { message: `status ${status}` } });
const noChoices = (code: number) => json(200, { error: { message: 'upstream failed', code } });
const hang: Reply = () => {};
const dropDuringBody =
  (headers: Record<string, string> = {}): Reply =>
  (res) => {
    res.writeHead(200, { 'content-type': 'application/json', ...headers });
    res.write('{"id":', () => res.socket?.destroy());
  };

let server: Server | undefined;

async function startServer(...replies: Reply[]) {
  const bodies: string[] = [];
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      bodies.push(body);
      (replies[bodies.length - 1] ?? failed(400))(res);
    });
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const provider = new OpenRouterProvider('test-key', { baseURL: `http://127.0.0.1:${port}` });
  return { provider, bodies };
}

function request(extra: Partial<StructuredRequest<BriefAnswer>> = {}) {
  const attempts: number[] = [];
  const usage: StructuredUsage[] = [];
  const req: StructuredRequest<BriefAnswer> = {
    model: 'deepseek/deepseek-v4-flash',
    schema: BriefAnswer,
    schemaName: BRIEF_SCHEMA_NAME,
    messages: [{ role: 'user', content: 'brief this' }],
    maxRetries: 0,
    transportRetries: 2,
    onAttempt: (n) => attempts.push(n),
    onUsage: (u) => usage.push(u),
    ...extra,
  };
  return { req, attempts, usage };
}

afterEach(async () => {
  vi.useRealTimers();
  if (!server) return;
  server.closeAllConnections();
  await new Promise((resolve) => server!.close(resolve));
  server = undefined;
});

describe('OpenRouterProvider single-call mode', () => {
  it('repeats the same request after a rate limit and reports attempts and usage', async () => {
    const { provider, bodies } = await startServer(failed(429), valid);
    const { req, attempts, usage } = request();

    const result = await provider.completeStructured(req);

    expect(result.data).toEqual(answer);
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toBe(bodies[0]);
    expect(attempts).toEqual([1, 2]);
    expect(usage).toEqual([{ tokensIn: 120, tokensOut: 30, costUsd: 0.002 }]);
  });

  it('sends the same brief answer schema that the token budget counts', async () => {
    const { provider, bodies } = await startServer(valid);
    const { req } = request();

    await provider.completeStructured(req);

    const sent = JSON.parse(bodies[0]!).response_format.json_schema;
    expect(JSON.parse(BRIEF_SCHEMA_TEXT)).toEqual({ name: sent.name, schema: sent.schema });
    expect(sent.schema.required).toEqual(['summary', 'risks', 'review_focus']);
  });

  it.each([
    ['a 200 without choices carrying code 429', noChoices(429)],
    ['a 200 without choices carrying code 502', noChoices(502)],
    ['a connection dropped while a chunked body is read', dropDuringBody()],
    [
      'a connection dropped while a body of declared length is read',
      dropDuringBody({ 'content-length': '500' }),
    ],
  ])('repeats after %s', async (_name, first) => {
    const { provider, bodies } = await startServer(first, valid);
    const { req, attempts } = request();

    await expect(provider.completeStructured(req)).resolves.toMatchObject({ data: answer });
    expect(bodies).toHaveLength(2);
    expect(attempts).toEqual([1, 2]);
  });

  it.each([
    ['a 400', failed(400)],
    ['a 200 without choices carrying code 402', noChoices(402)],
  ])('does not repeat %s', async (_name, reply) => {
    const { provider, bodies } = await startServer(reply, valid);
    const { req, attempts } = request();

    const error = await provider.completeStructured(req).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(LlmTransportError);
    expect((error as LlmTransportError).kind).toBe('rejected');
    expect(bodies).toHaveLength(1);
    expect(attempts).toEqual([1]);
  });

  it.each([
    ['text that is not JSON', 'sorry, no'],
    ['JSON outside the brief contract', JSON.stringify({ ...answer, summary: '  ' })],
  ])('fails on %s without asking again, after reporting usage', async (_name, content) => {
    const { provider, bodies } = await startServer(completion(content), valid);
    const { req, usage } = request();

    await expect(provider.completeStructured(req)).rejects.toThrow(/schema validation/);
    expect(bodies).toHaveLength(1);
    expect(usage).toEqual([{ tokensIn: 120, tokensOut: 30, costUsd: 0.002 }]);
  });

  it('rejects when aborted while the request hangs and sends nothing more', async () => {
    const controller = new AbortController();
    const { provider, bodies } = await startServer((res) => {
      controller.abort();
      hang(res);
    }, valid);
    const { req, attempts } = request({ signal: controller.signal });

    await expect(provider.completeStructured(req)).rejects.toThrow();
    expect(bodies).toHaveLength(1);
    expect(attempts).toEqual([1]);
  });

  it('reports a request timeout as a network failure and does not repeat it', async () => {
    const { provider, bodies } = await startServer(hang, valid);
    const { req, attempts } = request({ timeoutMs: 200 });

    const error = await provider.completeStructured(req).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(LlmTransportError);
    expect(error).toMatchObject({ kind: 'network', status: null });
    expect(bodies).toHaveLength(1);
    expect(attempts).toEqual([1]);
  });
});

describe('sendWithRetries', () => {
  const unavailable = () => Object.assign(new Error('unavailable'), { status: 503 });

  it('waits 1 s and then 4 s, and gives up after the allowed retries', async () => {
    vi.useFakeTimers();
    let sent = 0;
    const outcome = sendWithRetries(
      async () => {
        sent++;
        throw unavailable();
      },
      { retries: 2, isConnectionError: () => false },
    ).catch((e: unknown) => e);

    await vi.advanceTimersByTimeAsync(999);
    expect(sent).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(sent).toBe(2);
    await vi.advanceTimersByTimeAsync(3999);
    expect(sent).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(sent).toBe(3);
    await expect(outcome).resolves.toMatchObject({ kind: 'server_error', status: 503 });
  });

  it('stops waiting when aborted between attempts', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    let sent = 0;
    const outcome = sendWithRetries(
      async () => {
        sent++;
        throw unavailable();
      },
      { retries: 2, signal: controller.signal, isConnectionError: () => false },
    ).catch((e: unknown) => e);

    await vi.advanceTimersByTimeAsync(500);
    controller.abort(new Error('deadline'));

    await expect(outcome).resolves.toMatchObject({ message: 'deadline' });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sent).toBe(1);
  });
});
