import { afterEach, describe, expect, it, vi } from 'vitest';
import { SERVER_INSTRUCTIONS } from '../src/instructions.js';
import { TOOL_ORDER } from '../src/server.js';
import { REPO_SLUG_MESSAGE } from '../src/domain/inputs.js';
import { call, connect, type Connected } from './helpers.js';

let c: Connected | undefined;
afterEach(async () => {
  await c?.close();
  c = undefined;
  vi.restoreAllMocks();
});

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const RUN = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };

describe('devdigest MCP server (in-process)', () => {
  it('lists the five tools in order with annotations, flat inputs and no alwaysLoad meta', async () => {
    c = await connect();
    const { tools } = await c.client.listTools();
    expect(tools.map((t) => t.name)).toEqual([...TOOL_ORDER]);
    expect(tools.map((t) => t.name)).toEqual([
      'devdigest_list_agents',
      'devdigest_run_agent_on_pr',
      'devdigest_get_findings',
      'devdigest_get_conventions',
      'devdigest_get_blast_radius',
    ]);
    expect(tools.map((t) => t.title)).toEqual([
      'List reviewer agents',
      'Run a reviewer agent on a pull request',
      'Get review findings',
      'Get repository conventions',
      'Get PR blast radius (not implemented)',
    ]);
    for (const t of tools) {
      expect(t.annotations).toEqual(t.name === 'devdigest_run_agent_on_pr' ? RUN : READ);
      expect(t.outputSchema).toBeDefined();
      expect(t._meta?.['anthropic/alwaysLoad']).toBeUndefined();
      const props = (t.inputSchema.properties ?? {}) as Record<string, { type?: string; description?: string }>;
      for (const [key, prop] of Object.entries(props)) {
        expect(prop.type, `${t.name}.${key}`).not.toBe('object');
        if (['repo', 'pr', 'response_format', 'agent', 'wait_seconds', 'run_id', 'severity'].includes(key)) {
          expect(prop.description, `${t.name}.${key}`).toBeTruthy();
        }
      }
    }
    const run = tools.find((t) => t.name === 'devdigest_run_agent_on_pr');
    expect(Object.keys(run?.inputSchema.properties ?? {})).toEqual(['repo', 'pr', 'agent', 'wait_seconds', 'response_format']);
  });

  it('serves instructions of 300-600 chars and the review-pr prompt', async () => {
    c = await connect();
    expect(SERVER_INSTRUCTIONS.length).toBeGreaterThanOrEqual(300);
    expect(SERVER_INSTRUCTIONS.length).toBeLessThanOrEqual(600);
    expect(c.client.getInstructions()).toBe(SERVER_INSTRUCTIONS);
    const { prompts } = await c.client.listPrompts();
    expect(prompts.map((p) => p.name)).toEqual(['review-pr']);
    const got = await c.client.getPrompt({ name: 'review-pr', arguments: { repo: 'acme/api', pr: '123' } });
    const text = got.messages.map((m) => (m.content.type === 'text' ? m.content.text : '')).join('\n');
    for (const needle of ['devdigest_list_agents', 'devdigest_run_agent_on_pr', 'devdigest_get_findings', 'acme/api#123']) {
      expect(text).toContain(needle);
    }
  });

  it('returns invalid input as an isError tool result, not a protocol error (A3)', async () => {
    c = await connect();
    const bad = await call(c, 'devdigest_get_conventions', { repo: '../etc' });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain(REPO_SLUG_MESSAGE);
    const badPr = await call(c, 'devdigest_get_blast_radius', { repo: 'acme/api', pr: 0 });
    expect(badPr.isError).toBe(true);
    expect(c.api.listConventions).not.toHaveBeenCalled();
  });

  it('does not validate structuredContent of error results (A4)', async () => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    c = await connect();
    c.api.listAgents.mockRejectedValueOnce(new Error('boom'));
    const res = await call(c, 'devdigest_list_agents', {});
    expect(res.isError).toBe(true);
    expect(res.structured).toBeUndefined();
    expect(res.text).toBe('Unexpected error in devdigest-mcp; details are in its stderr log.');
  });

  it('returns not_implemented for blast radius as a normal result', async () => {
    c = await connect();
    const res = await call(c, 'devdigest_get_blast_radius', { repo: 'acme/api', pr: 5 });
    expect(res.isError).toBeFalsy();
    expect(res.structured).toEqual({ status: 'not_implemented', repo: 'acme/api', pr: 5, message: 'Blast radius is not implemented yet.' });
  });

  it('never writes to stdout while serving tool calls', async () => {
    const write = vi.spyOn(process.stdout, 'write');
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    c = await connect();
    await call(c, 'devdigest_list_agents', {});
    await call(c, 'devdigest_get_conventions', { repo: 'nope/nope' });
    await call(c, 'devdigest_get_conventions', { repo: '../x' });
    c.api.listAgents.mockRejectedValueOnce(new Error('boom'));
    await call(c, 'devdigest_list_agents', {});
    expect(write).not.toHaveBeenCalled();
    expect(stderr).toHaveBeenCalled();
  });
});
