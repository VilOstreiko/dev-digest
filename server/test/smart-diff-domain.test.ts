import { describe, it, expect } from 'vitest';
import { SmartDiff, type SmartDiffRole } from '@devdigest/shared';
import { buildSmartDiff, classifyPath, type PullFile, type ReviewFinding } from '../src/modules/smart-diff/domain.js';
import {
  FALLBACK_ROLE,
  ROLE_RULES,
  SMART_DIFF_OPTIONS,
  SMART_DIFF_ROLE_ORDER,
  SPLIT_TOO_BIG_LINES,
} from '../src/modules/smart-diff/constants.js';

const table: Array<[string, SmartDiffRole]> = [
  ['__tests__/__snapshots__/x.snap', 'boilerplate'],
  ['.claude/skills/security/SKILL.md', 'wiring'],
  ['e2e/README.md', 'tests'],
  ['pnpm-lock.yaml', 'boilerplate'],
  ['client/pnpm-lock.yaml', 'boilerplate'],
  ['reviewer-core/package-lock.json', 'boilerplate'],
  ['yarn.lock', 'boilerplate'],
  ['Cargo.lock', 'boilerplate'],
  ['packages/a/dist/index.js', 'boilerplate'],
  ['build/out.js', 'boilerplate'],
  ['src/api.generated.ts', 'boilerplate'],
  ['vendor/x.min.js', 'boilerplate'],
  ['src/foo.test.ts', 'tests'],
  ['src/Foo.test.tsx', 'tests'],
  ['server/test/x.it.test.ts', 'tests'],
  ['a.spec.ts', 'tests'],
  ['server/test/helpers/pg.ts', 'tests'],
  ['src/__tests__/a.ts', 'tests'],
  ['src/index.ts', 'wiring'],
  ['vitest.config.ts', 'wiring'],
  ['tsconfig.base.json', 'wiring'],
  ['.eslintrc.cjs', 'wiring'],
  ['.env.example', 'wiring'],
  ['docker-compose.yml', 'wiring'],
  ['.github/workflows/ci.yml', 'wiring'],
  ['docs/guide.ts', 'docs'],
  ['CHANGELOG.md', 'docs'],
  ['LICENSE', 'docs'],
  ['server/README.md', 'docs'],
  ['notes.md', 'docs'],
  ['src/config.ts', 'core'],
  ['src/rebuild/x.ts', 'core'],
  ['src/testing/util.ts', 'core'],
  ['nested/e2e/x.ts', 'core'],
];

const file = (path: string, additions = 1, deletions = 0): PullFile => ({ path, additions, deletions });
const finding = (path: string, startLine: number, dismissedAt: Date | null = null): ReviewFinding => ({
  file: path,
  startLine,
  dismissedAt,
});

describe('classifyPath', () => {
  it.each(table)('%s -> %s', (path, role) => {
    expect(classifyPath(path, ROLE_RULES, FALLBACK_ROLE)).toBe(role);
  });
});

describe('buildSmartDiff', () => {
  it('returns all five groups in display order, empty ones included', () => {
    const out = buildSmartDiff([file('src/a.ts')], [], SMART_DIFF_OPTIONS);
    expect(out.groups.map((g) => g.role)).toEqual([...SMART_DIFF_ROLE_ORDER]);
    expect(out.groups.map((g) => g.files.length)).toEqual([1, 0, 0, 0, 0]);
  });

  it('collects distinct sorted finding lines, skipping dismissed and unknown paths', () => {
    const out = buildSmartDiff(
      [file('src/a.ts'), file('src/a.test.ts')],
      [
        finding('src/a.ts', 9),
        finding('src/a.ts', 3),
        finding('src/a.ts', 9),
        finding('src/a.ts', 5, new Date()),
        finding('src/gone.ts', 1),
      ],
      SMART_DIFF_OPTIONS,
    );
    expect(out.groups[0]!.files[0]!.finding_lines).toEqual([3, 9]);
    expect(out.groups[1]!.files[0]!.finding_lines).toEqual([]);
    expect(out.groups.flatMap((g) => g.files).map((f) => f.path)).not.toContain('src/gone.ts');
  });

  it('flips too_big above the threshold and leaves pseudocode_summary null', () => {
    const at = buildSmartDiff([file('a.ts', SPLIT_TOO_BIG_LINES - 10, 10)], [], SMART_DIFF_OPTIONS);
    expect(at.split_suggestion).toEqual({ total_lines: SPLIT_TOO_BIG_LINES, too_big: false, proposed_splits: [] });
    const over = buildSmartDiff([file('a.ts', SPLIT_TOO_BIG_LINES, 1)], [], SMART_DIFF_OPTIONS);
    expect(over.split_suggestion.too_big).toBe(true);
    expect(over.groups[0]!.files[0]!.pseudocode_summary).toBeNull();
    expect(() => SmartDiff.parse(over)).not.toThrow();
  });
});
