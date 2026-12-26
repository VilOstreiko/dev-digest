#!/usr/bin/env node
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const USAGE = `usage: collect.mjs --list
       collect.mjs [--brief] [--session <id>]... [--since <ISO time>] [--until <ISO time>]
       collect.mjs [--session <id>] --agent <agent id>`;

function fail(message, code = 2) {
  console.error(message);
  process.exit(code);
}

function readArgs() {
  try {
    return parseArgs({
      options: {
        list: { type: 'boolean' },
        brief: { type: 'boolean' },
        session: { type: 'string', multiple: true },
        agent: { type: 'string' },
        since: { type: 'string' },
        until: { type: 'string' },
      },
    }).values;
  } catch (error) {
    return fail(`${error.message}\n${USAGE}`);
  }
}

const args = readArgs();
const projectsDir = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'projects');
const projectDir = join(projectsDir, process.cwd().replace(/[^a-zA-Z0-9]/g, '-'));

const SECRET = /\b(?:sk-|gh[opsu]_|github_pat_|xox[abp]-|AKIA|eyJ)[\w.-]{8,}|((?:api[_-]?key|token|secret|password)["']?\s*[:=]\s*["']?)[^\s"',]{6,}/gi;
const clean = (text, max = 160) =>
  String(text ?? '')
    .replaceAll(homedir(), '~')
    .replace(SECRET, (_, key) => `${key ?? ''}[redacted]`)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
const num = (n) => Math.round(n).toLocaleString('en-US');
const clock = (ms) => new Date(ms).toISOString().slice(5, 19).replace('T', ' ');
const minutes = (ms) => `${(ms / 60000).toFixed(1)}m`;

function parseTime(name) {
  if (!args[name]) return undefined;
  const ms = Date.parse(args[name]);
  return Number.isNaN(ms) ? fail(`--${name}: not a date: ${args[name]}`) : ms;
}

function readRows(file) {
  const rows = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line) continue;
    try {
      const row = JSON.parse(line);
      if ((row.type === 'user' || row.type === 'assistant') && row.message && row.timestamp) {
        rows.push({ ...row, at: Date.parse(row.timestamp) });
      }
    } catch {
      continue;
    }
  }
  return rows;
}

const blocks = (row) => {
  const content = row.message.content;
  return typeof content === 'string' ? [{ type: 'text', text: content }] : (content ?? []);
};
const textOf = (content) =>
  typeof content === 'string' ? content : (content ?? []).map((b) => b.text ?? `[${b.type}]`).join(' ');
const promptOf = (row) => {
  if (row.type !== 'user' || row.isCompactSummary) return '';
  if (row.isMeta && row.origin?.kind !== 'coordinator') return '';
  const list = blocks(row);
  if (list.some((b) => b.type === 'tool_result')) return '';
  return list.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
};

function sessionFile(id) {
  const local = join(projectDir, `${id}.jsonl`);
  if (existsSync(local)) return local;
  for (const dir of existsSync(projectsDir) ? readdirSync(projectsDir) : []) {
    const file = join(projectsDir, dir, `${id}.jsonl`);
    if (existsSync(file)) return file;
  }
  return fail(`session not found: ${id}`);
}

function agentFiles(session) {
  const dir = join(session.replace(/\.jsonl$/, ''), 'subagents');
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true })
    .filter((name) => /(^|\/)agent-[^/]+\.jsonl$/.test(name))
    .map((name) => join(dir, name));
}

function readMeta(file) {
  try {
    return JSON.parse(readFileSync(file.replace(/\.jsonl$/, '.meta.json'), 'utf8'));
  } catch {
    return {};
  }
}

function errorKind(text) {
  if (/hook error/i.test(text)) return 'guard';
  if (/permission|user doesn't want|denied by/i.test(text.slice(0, 200))) return 'denied';
  return /^Exit code/.test(text) ? 'exit' : 'tool';
}

function filesNamedIn(command, cwd, root) {
  const found = new Set();
  let base = cwd;
  for (const token of command.split(/[\s;|&()<>"'`=]+/)) {
    if (!token || token.startsWith('-') || token.length > 300) continue;
    const path = isAbsolute(token) ? token : resolve(base, token);
    if (!path.startsWith(`${root}/`) && path !== root) continue;
    let info;
    try {
      info = statSync(path);
    } catch {
      continue;
    }
    if (info.isDirectory() && command.includes(`cd ${token}`)) base = path;
    if (info.isFile()) found.add(relative(root, path));
  }
  return found;
}

function analyse(rows, root = rows.find((row) => row.cwd)?.cwd ?? process.cwd()) {
  const requests = new Map();
  const calls = new Map();
  const errors = new Map();
  const files = new Map();
  const segments = [];
  for (const row of rows) {
    const prompt = promptOf(row);
    if (prompt) segments.push({ start: row.at, end: row.at, prompt });
    if (segments.length) segments.at(-1).end = row.at;
    if (row.type === 'assistant' && row.message.usage) {
      const known = requests.get(row.message.id);
      requests.set(row.message.id, {
        at: known?.at ?? row.at,
        last: row.at,
        model: row.message.model,
        usage: row.message.usage,
      });
    }
    for (const block of blocks(row)) {
      if (block.type === 'tool_use' && !calls.has(block.id)) {
        calls.set(block.id, { at: row.at, name: block.name, input: block.input ?? {} });
        const named =
          block.name === 'Read' && block.input?.file_path?.startsWith(`${root}/`)
            ? [relative(root, block.input.file_path)]
            : block.name === 'Bash'
              ? filesNamedIn(block.input?.command ?? '', row.cwd ?? root, root)
              : [];
        for (const file of named) files.set(file, (files.get(file) ?? 0) + 1);
      }
      if (block.type === 'tool_result') {
        const text = textOf(block.content);
        const call = calls.get(block.tool_use_id);
        if (call) call.size = text.length;
        if (block.is_error && !errors.has(block.tool_use_id)) {
          const kind = errorKind(text);
          const full = text.replace(/^PreToolUse:\w+ hook error: \[.*?\]: /, '').replace(/<\/?tool_use_error>/g, '').trim();
          const detail = kind === 'exit' && full.length > 160 ? `${full.split('\n')[0]} ... ${full.slice(-130)}` : full;
          errors.set(block.tool_use_id, { kind, tool: call?.name ?? '?', detail });
          if (call) call.error = detail;
        }
      }
    }
  }
  const tokens = { input: 0, write: 0, read: 0, output: 0, peak: 0 };
  const models = new Set();
  const rewrites = [];
  let previous;
  for (const request of requests.values()) {
    const u = request.usage;
    const input = u.input_tokens ?? 0;
    const write = u.cache_creation_input_tokens ?? 0;
    const read = u.cache_read_input_tokens ?? 0;
    const output = u.output_tokens ?? 0;
    const context = input + write + read;
    tokens.input += input;
    tokens.write += write;
    tokens.read += read;
    tokens.output += output;
    tokens.peak = Math.max(tokens.peak, context + output);
    if (request.model && request.model !== '<synthetic>') models.add(request.model.replace(/^claude-/, ''));
    if (previous && write > 20000 && write > context / 2) {
      rewrites.push({ at: request.at, write, gap: request.at - previous.last });
    }
    previous = request;
  }
  tokens.total = tokens.input + tokens.write + tokens.read + tokens.output;
  return { requests, calls, errors, files, segments, tokens, models, rewrites };
}

function table(head, rows) {
  if (!rows.length) return console.log('(none)');
  console.log(`| ${head.join(' | ')} |\n|${head.map(() => '---').join('|')}|`);
  for (const row of rows) console.log(`| ${row.map((c) => String(c).replaceAll('|', '\\|')).join(' | ')} |`);
}

function listSessions() {
  if (!existsSync(projectDir)) fail(`no transcripts for this directory: ${projectDir}`);
  const sessions = readdirSync(projectDir)
    .filter((name) => name.endsWith('.jsonl'))
    .map((name) => join(projectDir, name))
    .map((file) => ({ file, rows: readRows(file) }))
    .filter(({ rows }) => rows.length)
    .sort((a, b) => a.rows[0].at - b.rows[0].at);
  table(
    ['Session', 'Start (UTC)', 'End (UTC)', 'Agents', 'Commands', 'First prompt'],
    sessions.map(({ file, rows }) => {
      const prompts = rows.map(promptOf).filter(Boolean);
      const commands = new Set(prompts.flatMap((p) => p.match(/<command-name>([^<]+)/)?.[1] ?? []));
      const first = prompts.find((p) => !p.startsWith('<command-name>/clear')) ?? '';
      return [
        basename(file, '.jsonl'),
        clock(rows[0].at),
        clock(rows.at(-1).at),
        agentFiles(file).length,
        [...commands].join(' ') || '-',
        clean(first.replace(/<[^>]+>/g, ' '), 80),
      ];
    }),
  );
}

function showAgent(sessions) {
  const matches = sessions.flatMap(agentFiles).filter((f) => basename(f).startsWith(`agent-${args.agent}`));
  if (matches.length !== 1) fail(`--agent ${args.agent}: ${matches.length} matches`);
  const events = [];
  const rows = readRows(matches[0]);
  const { calls, segments } = analyse(rows);
  for (const s of segments) events.push([s.start, `PROMPT ${clean(s.prompt, 300)}`]);
  for (const row of rows.filter((r) => r.type === 'assistant')) {
    for (const b of blocks(row)) if (b.type === 'text' && b.text.trim()) events.push([row.at, `SAYS ${clean(b.text, 300)}`]);
  }
  for (const c of calls.values()) {
    const target = c.input.file_path ?? c.input.command ?? c.input.pattern ?? JSON.stringify(c.input);
    const result = c.error === undefined ? `${num(c.size ?? 0)} chars` : `ERROR ${clean(c.error, 200)}`;
    events.push([c.at, `${c.name} ${clean(target, 160)} -> ${result}`]);
  }
  const meta = readMeta(matches[0]);
  console.log(`# ${meta.agentType ?? '?'} - ${clean(meta.description)}\n`);
  for (const [at, line] of events.sort((a, b) => a[0] - b[0])) console.log(`${clock(at)} ${line}`);
}

function report(sessions) {
  const since = parseTime('since') ?? -Infinity;
  const actors = [];
  for (const file of sessions) {
    const id = basename(file, '.jsonl').slice(0, 8);
    const all = readRows(file);
    const root = all.find((row) => row.cwd)?.cwd;
    const retro = all.findLast((row) => /<command-name>\/?workflow-retro</.test(promptOf(row)));
    const until = parseTime('until') ?? retro?.at ?? Infinity;
    const inWindow = (row) => row.at >= since && row.at < until;
    actors.push({ name: `main ${id}`, main: true, ...analyse(all.filter(inWindow), root) });
    for (const agent of agentFiles(file)) {
      const rows = readRows(agent).filter(inWindow);
      if (!rows.length) continue;
      const meta = readMeta(agent);
      actors.push({
        id: basename(agent, '.jsonl').slice('agent-'.length),
        type: meta.agentType ?? '?',
        depth: meta.spawnDepth ?? 1,
        description: clean(meta.description, 60),
        ...analyse(rows, root),
      });
    }
  }
  const agents = actors.filter((a) => !a.main).sort((a, b) => (a.segments[0]?.start ?? 0) - (b.segments[0]?.start ?? 0));
  agents.forEach((a, i) => (a.name = `#${i + 1} ${a.type}`));
  const ordered = [...actors.filter((a) => a.main), ...agents];
  const sum = (list, key) => list.reduce((n, a) => n + a.tokens[key], 0);
  const tokenCells = (list) => ['total', 'input', 'write', 'read', 'output'].map((key) => num(sum(list, key)));

  const runs = agents.flatMap((a) => a.segments.map((s, i) => ({ ...s, agent: a, round: i + 1 })));
  runs.sort((a, b) => a.start - b.start);
  const edges = runs.flatMap((r) => [[r.start, 1], [r.end, -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let active = 0;
  let peak = 0;
  for (const [, step] of edges) peak = Math.max(peak, (active += step));

  console.log(`Sessions: ${sessions.length}. Agents: ${agents.length}. Agent runs (launches and follow-up messages): ${runs.length}. Peak parallel: ${peak}.`);
  console.log('\n## Tokens processed\n');
  table(['Scope', 'Total', 'Fresh input', 'Cache write', 'Cache read', 'Output'], [
    ['Everything', ...tokenCells(ordered)],
    ['Main session', ...tokenCells(ordered.filter((a) => a.main))],
    ['Agents', ...tokenCells(agents)],
  ]);

  console.log('\n## Actors\n');
  table(
    ['Actor', 'Agent id', 'Task', 'Model', 'Runs', 'Active', 'Requests', 'Tools', 'Errors', 'Total', 'Cache write', 'Output', 'Peak context'],
    ordered.map((a) => [
      a.name + (a.depth > 1 ? ` (depth ${a.depth})` : ''),
      a.id ?? '-',
      a.description ?? '-',
      [...a.models].join(', ') || '-',
      a.main ? '-' : a.segments.length,
      a.main ? '-' : minutes(a.segments.reduce((n, s) => n + s.end - s.start, 0)),
      a.requests.size,
      a.calls.size,
      a.errors.size,
      num(a.tokens.total),
      num(a.tokens.write),
      num(a.tokens.output),
      num(a.tokens.peak),
    ]),
  );

  console.log('\n## Order of runs (UTC)\n');
  table(
    ['Start', 'End', 'Took', 'Agent', 'Run', 'In parallel with'],
    runs.map((r) => {
      const parallel = runs.filter((o) => o !== r && o.start < r.end && r.start < o.end).map((o) => o.agent.name);
      return [clock(r.start), clock(r.end), minutes(r.end - r.start), r.agent.name, r.round, [...new Set(parallel)].join(', ') || '-'];
    }),
  );

  if (args.brief) return;

  console.log('\n## Tool errors\n');
  for (const a of ordered.filter((x) => x.errors.size)) {
    const list = [...a.errors.values()];
    const kinds = Object.entries(Object.groupBy(list, (e) => e.kind)).map(([k, v]) => `${k} ${v.length}`);
    console.log(`- ${a.name}: ${kinds.join(', ')}`);
    const samples = list.sort((x, y) => (x.kind === 'exit') - (y.kind === 'exit')).slice(0, 6);
    for (const e of samples) console.log(`  - [${e.kind}] ${e.tool}: ${clean(e.detail)}`);
  }

  console.log('\n## Files opened or named in a command by two or more actors\n');
  const readers = new Map();
  for (const a of ordered) for (const [file, n] of a.files) readers.set(file, [...(readers.get(file) ?? []), `${a.name} x${n}`]);
  const shared = [...readers].filter(([, who]) => who.length > 1).sort((a, b) => b[1].length - a[1].length);
  table(['File', 'Actors'], shared.slice(0, 25).map(([file, who]) => [file, who.join(', ')]));
  if (shared.length > 25) console.log(`(${shared.length - 25} more)`);

  console.log('\n## Cache rewritten in the middle of a run\n');
  table(
    ['Actor', 'At', 'Tokens written again', 'Idle before'],
    ordered.flatMap((a) => a.rewrites.map((r) => [a.name, clock(r.at), num(r.write), minutes(r.gap)])),
  );
}

if (args.list) {
  listSessions();
} else {
  const ids = args.session ?? [process.env.CLAUDE_CODE_SESSION_ID].filter(Boolean);
  if (!ids.length) fail(`no session id\n${USAGE}`);
  const sessions = [...new Set(ids)].map(sessionFile);
  if (args.agent) showAgent(sessions);
  else report(sessions);
}
