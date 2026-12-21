#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { DevDigestApi } from './api/client.js';
import { Resolver } from './api/resolve.js';
import { loadConfig } from './config.js';
import { logger } from './logger.js';
import { SERVER_NAME, SERVER_VERSION, createServer } from './server.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const api = new DevDigestApi(config);
  const server = createServer({ api, resolver: new Resolver(api), config });
  await server.connect(new StdioServerTransport());
  logger.info('devdigest-mcp started', { name: SERVER_NAME, version: SERVER_VERSION, apiUrl: config.apiUrl });
}

main().catch((err: unknown) => {
  logger.error('fatal', { error: err instanceof Error ? err.message : String(err), stack: err instanceof Error ? err.stack : undefined });
  process.exit(1);
});
