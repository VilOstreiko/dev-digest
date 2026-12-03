import type { IntentSource, PrIntentRecord } from "@devdigest/shared";

export function confidenceKey(c: PrIntentRecord["confidence"]) {
  return `intent.confidence.${c}` as const;
}

export function reasonKey(reason: NonNullable<IntentSource["reason"]>) {
  return `intent.reason.${reason}` as const;
}

export function statusKey(status: IntentSource["status"]) {
  return `intent.status.${status}` as const;
}

export function confidenceColor(c: PrIntentRecord["confidence"]): string {
  if (c === "high") return "var(--ok)";
  if (c === "medium") return "var(--warn)";
  return "var(--text-muted)";
}

export function sourceLabel(src: IntentSource): string {
  return src.url_host ? `${src.url_host} · ${src.ref}` : src.ref;
}

export function unavailableSources(sources: IntentSource[]): IntentSource[] {
  return sources.filter((x) => x.status === "unavailable");
}

export function isMissingContext(intent: PrIntentRecord): boolean {
  return intent.confidence === "low";
}
