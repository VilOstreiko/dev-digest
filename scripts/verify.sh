#!/usr/bin/env bash
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

STATE="$(git rev-parse --absolute-git-dir)/verify"
SUMMARY="$STATE/full.txt"
FAIL_LINES=40
FAILED=0

usage() {
  cat <<'TXT'
Usage:
  ./scripts/verify.sh step <server|client|reviewer-core> [test files...] [--related <source files...>]
  ./scripts/verify.sh full [server] [client] [reviewer-core]
  ./scripts/verify.sh status

step    typecheck plus the named test files and the unit tests that import the named sources;
        file paths are relative to the package
full    every check of the touched packages (against origin/main) or of the named ones,
        packages in parallel
status  the last full run, and whether the code has changed since: CURRENT, STALE or NONE

Prints one line per check with its real exit code, and the end of the log only on failure.
Exit code: 0 all passed, 1 a check failed or the last full run is not current, 2 wrong usage.
TXT
}

die() {
  echo "verify: $1" >&2
  usage >&2
  exit 2
}

is_package() {
  case "$1" in
    server | client | reviewer-core) return 0 ;;
    *) return 1 ;;
  esac
}

fingerprint() {
  local index="$STATE/index.$$" hash
  cp "$(git rev-parse --git-path index)" "$index" 2>/dev/null
  GIT_INDEX_FILE="$index" git add -A -- server client reviewer-core >/dev/null 2>&1
  hash="$(GIT_INDEX_FILE="$index" git ls-files -s -- server client reviewer-core ':!*.md' | git hash-object --stdin)"
  rm -f "$index"
  echo "$hash"
}

run_check() {
  local package="$1" name="$2" log code started detail
  shift 2
  log="$LOGS/$package-$name.log"
  started=$SECONDS
  (cd "$package" && "$@") >"$log" 2>&1 </dev/null
  code=$?
  if [ "$code" -eq 0 ]; then
    detail="$(sed $'s/\033\\[[0-9;]*m//g' "$log" | grep -E '^ *Tests  ' | tail -1 | tr -s ' ')"
    echo "PASS exit=0 $((SECONDS - started))s $package $name${detail:+ —$detail}"
    return
  fi
  FAILED=1
  echo "FAIL exit=$code $((SECONDS - started))s $package $name — log: $log"
  sed $'s/\033\\[[0-9;]*m//g' "$log" | tail -"$FAIL_LINES"
}

typecheck() {
  if [ "$1" = reviewer-core ]; then
    run_check "$1" typecheck npm run -s typecheck
  else
    run_check "$1" typecheck pnpm -s typecheck
  fi
}

run_vitest() {
  local package="$1" name="$2"
  shift 2
  run_check "$package" "$name" ./node_modules/.bin/vitest "$@"
}

server_integration() {
  if docker info >/dev/null 2>&1; then
    run_vitest server integration run .it.test
  else
    echo "SKIP server integration — Docker is not running"
  fi
}

package_checks() {
  typecheck "$1"
  if [ "$1" = server ]; then
    run_vitest server unit run --exclude '**/*.it.test.ts'
    run_check server lint-arch-imports pnpm -s lint:arch:imports
  else
    run_vitest "$1" unit run
  fi
}

start_lane() {
  local lane="$1"
  shift
  (
    "$@" >"$LOGS/$lane.lane"
    exit "$FAILED"
  ) &
  LANES+=("$lane:$!")
}

touched_packages() {
  local base files package
  base="$(git merge-base origin/main HEAD)" || return 1
  files="$(git diff --name-only "$base"; git ls-files --others --exclude-standard)"
  for package in server client reviewer-core; do
    if grep -v '\.md$' <<<"$files" | grep -q "^$package/"; then
      echo "$package"
    elif [ "$package" = reviewer-core ] && grep -q '^server/src/vendor/shared/' <<<"$files"; then
      echo "$package"
    fi
  done
}

cmd_step() {
  local package="${1:-}" related=0 arg
  local tests=() sources=()
  is_package "$package" || die "step needs a package"
  shift
  for arg in "$@"; do
    if [ "$arg" = --related ]; then
      related=1
    elif [ ! -e "$package/$arg" ]; then
      die "no such file: $package/$arg"
    elif [ "$related" -eq 1 ]; then
      sources+=("$arg")
    else
      tests+=("$arg")
    fi
  done
  LOGS="$(mktemp -d "$STATE/step.XXXXXX")"
  typecheck "$package"
  if [ "${#tests[@]}" -gt 0 ]; then
    run_vitest "$package" tests run "${tests[@]}"
  fi
  if [ "${#sources[@]}" -gt 0 ]; then
    run_vitest "$package" related related "${sources[@]}" --run --passWithNoTests --exclude '**/*.it.test.ts'
  fi
  [ "$FAILED" -eq 0 ] && rm -rf "$LOGS"
  return "$FAILED"
}

cmd_full() {
  local packages=("$@") package lane before after result
  for package in "$@"; do
    is_package "$package" || die "unknown package: $package"
  done
  if [ "$#" -eq 0 ]; then
    packages=()
    while read -r package; do
      packages+=("$package")
    done < <(touched_packages)
  fi
  if [ "${#packages[@]}" -eq 0 ]; then
    echo "verify: no touched packages"
    return 0
  fi
  if [[ " ${packages[*]} " == *" reviewer-core "* && " ${packages[*]} " != *" server "* ]]; then
    packages+=(server)
  fi
  LOGS="$STATE/full"
  rm -rf "$LOGS" "$SUMMARY"
  mkdir -p "$LOGS"
  before="$(fingerprint)"
  LANES=()
  for package in "${packages[@]}"; do
    start_lane "$package" package_checks "$package"
    [ "$package" = server ] && start_lane server-integration server_integration
  done
  for lane in "${LANES[@]}"; do
    wait "${lane##*:}" || FAILED=1
    cat "$LOGS/${lane%%:*}.lane"
  done
  after="$(fingerprint)"
  if [ "$before" != "$after" ]; then
    echo "verify: the code changed during the run; run it again" >&2
    return 1
  fi
  result=PASS
  [ "$FAILED" -eq 0 ] || result=FAIL
  {
    echo "$after"
    echo "Result: $result — packages: ${packages[*]}"
    cat "$LOGS"/*.lane | grep -E '^(PASS|FAIL|SKIP) '
  } >"$SUMMARY"
  echo "Result: $result"
  return "$FAILED"
}

cmd_status() {
  if [ ! -f "$SUMMARY" ]; then
    echo "NONE — no full run recorded"
    return 1
  fi
  local state=CURRENT
  [ "$(head -1 "$SUMMARY")" = "$(fingerprint)" ] || state=STALE
  echo "$state"
  tail -n +2 "$SUMMARY"
  echo "Logs: $STATE/full"
  [ "$state" = CURRENT ] && grep -q '^Result: PASS' "$SUMMARY"
}

mkdir -p "$STATE"
command="${1:-}"
[ "$#" -gt 0 ] && shift
case "$command" in
  step) cmd_step "$@" ;;
  full) cmd_full "$@" ;;
  status) cmd_status ;;
  *) die "unknown command: ${command:-none}" ;;
esac
