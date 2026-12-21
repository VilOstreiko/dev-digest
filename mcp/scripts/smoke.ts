import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const entry = fileURLToPath(new URL('../dist/index.js', import.meta.url));

const { values } = parseArgs({
  options: {
    repo: { type: 'string' },
    pr: { type: 'string' },
    run: { type: 'boolean', default: false },
    agent: { type: 'string' },
  },
});

const usage = 'usage: npm run smoke -- --repo owner/name --pr N [--run --agent ID]';
const repo = values.repo;
const pr = Number(values.pr);
if (!repo || !Number.isInteger(pr) || pr < 1) {
  console.error(usage);
  process.exit(2);
}
if (values.run && !values.agent) {
  console.error(`--run requires --agent ID\n${usage}`);
  process.exit(2);
}

const env: Record<string, string> = {};
for (const [key, value] of Object.entries(process.env)) {
  if (value !== undefined) env[key] = value;
}

const client = new Client({ name: 'devdigest-mcp-smoke', version: '0.0.0' });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [entry], env }));

let failed = false;

function report(label: string, text: string, isError: boolean): void {
  const chars = text.length;
  const tokens = Math.ceil(chars / 4);
  console.log(`${isError ? 'ERROR' : 'ok   '} ${label.padEnd(28)} ${String(chars).padStart(7)} chars  ~${String(tokens).padStart(6)} tokens`);
  if (isError) {
    failed = true;
    console.log(`      ${text}`);
  }
}

async function call(name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args });
  const content = Array.isArray(result.content) ? result.content : [];
  const text = content.map((part) => (part.type === 'text' ? part.text : '')).join('\n');
  report(name, text, result.isError === true);
  return { text, structured: result.structuredContent as Record<string, unknown> | undefined };
}

try {
  const { tools } = await client.listTools();
  console.log(`tools (${tools.length}): ${tools.map((tool) => tool.name).join(', ')}`);
  report('tools/list', JSON.stringify(tools), false);

  await call('devdigest_list_agents', { response_format: 'concise' });
  await call('devdigest_get_conventions', { repo });
  await call('devdigest_get_findings', { repo, pr });
  await call('devdigest_get_findings', { repo, pr, response_format: 'detailed' });
  await call('devdigest_get_blast_radius', { repo, pr });
  await call('devdigest_get_blast_radius', { repo, pr, response_format: 'detailed' });

  if (values.run) {
    await call('devdigest_run_agent_on_pr', { repo, pr, agent: values.agent });
  }
} finally {
  await client.close();
}

process.exit(failed ? 1 : 0);
