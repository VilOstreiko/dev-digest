import { readFileSync } from "node:fs";

const FORBIDDEN = [
  [/\blint:arch:baseline\b/, "baseline rewrites are never allowed"],
  [/(--update\b|\s-u(\s|$))/, "update flags rewrite baselines or snapshots"],
  [/\bdb:/, "database scripts are never allowed"],
  [/(^|\s)(pnpm|npm|yarn)\s+(i|install|add|remove|ci)\b/, "installs are never allowed"],
  [/\$\(|`/, "command substitution is not allowed"],
  [/\btee\b/, "tee writes files"],
  [/\bxargs\b/, "xargs can run arbitrary commands"],
  [/\bsed\s+(-\w*i|--in-place)/, "sed -i edits files"],
  [/\bfind\b.*(-delete|-exec|-execdir|-ok)\b/, "find -delete and -exec are not allowed"],
  [/--output(-to)?\b(?!-type)/, "output options write files"],
  [/\.devdigest\b|secrets\.json|(^|[\s/"'])\.env(\.[\w.-]+)?(?=$|[\s/"'])/, "secret files are never read"],
];

const GIT_READ = /^git\s+(diff|log|show|status|merge-base|rev-parse|ls-files|grep|blame)(\s|$)/;

const ALLOWED = [
  /^cd(\s|$)/,
  GIT_READ,
  /^pnpm\s+(-s\s+)?lint:arch(:imports|:routes)?(\s|$)/,
  /^pnpm\s+(-s\s+)?typecheck(\s|$)/,
  /^pnpm\s+(-s\s+)?test(\s|$)/,
  /^pnpm\s+(-s\s+)?exec\s+vitest\s+run(\s|$)/,
  /^npm\s+(-s\s+)?test(\s|$)/,
  /^npm\s+(-s\s+)?run\s+typecheck(\s|$)/,
  /^npx\s+depcruise\s.*--output-type\s+err(\s|$)/,
  /^(ls|cat|rg|grep|wc|head|tail|diff|cmp|find)(\s|$)/,
];

function block(reason) {
  process.stderr.write(`readonly-bash-guard: blocked — ${reason}. This agent is read-only; report the need instead.\n`);
  process.exit(2);
}

function checkCommand(command) {
  const cleaned = command.replace(/2>&1/g, "").replace(/2>\/dev\/null/g, "");
  if (/>/.test(cleaned)) block("output redirection is not allowed");
  for (const [pattern, reason] of FORBIDDEN) {
    if (pattern.test(cleaned)) block(reason);
  }
  const segments = cleaned.split(/&&|\|\||;|\|/).map((s) => s.trim()).filter(Boolean);
  if (segments.length === 0) block("empty command");
  for (const segment of segments) {
    const bare = segment.replace(/^(\w+=\S+\s+)+/, "");
    if (!ALLOWED.some((pattern) => pattern.test(bare))) {
      block(`"${segment}" is not on the read-only allowlist`);
    }
  }
}

let input;
try {
  input = JSON.parse(readFileSync(0, "utf8"));
} catch {
  process.exit(0);
}

const { tool_name: toolName, tool_input: toolInput = {} } = input;

if (toolName === "Bash" && typeof toolInput.command === "string") {
  checkCommand(toolInput.command);
}

process.exit(0);
