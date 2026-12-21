import { describe, expect, it } from 'vitest';
import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';

describe('MCP SDK v2 smoke (A1, A2)', () => {
  it('exports McpServer and StdioServerTransport and links an in-memory client', async () => {
    expect(typeof StdioServerTransport).toBe('function');
    const server = new McpServer({ name: 'smoke', version: '0.0.0' }, { instructions: 'x' });
    const client = new Client({ name: 'smoke-client', version: '0.0.0' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(a), client.connect(b)]);
    expect(client.getInstructions()).toBe('x');
    const listed = await client.listTools();
    expect(listed.tools).toEqual([]);
    await client.close();
    await server.close();
  });
});
