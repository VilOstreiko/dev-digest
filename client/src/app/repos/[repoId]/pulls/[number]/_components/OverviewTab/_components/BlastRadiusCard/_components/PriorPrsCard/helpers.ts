import type { PrHistoryResponse } from "@devdigest/shared";

export type HistoryHint = "history.noToken" | "history.error" | null;

export function hintKey(reason: PrHistoryResponse["reason"]): HistoryHint {
  if (reason === "no_token") return "history.noToken";
  if (reason === "github_error") return "history.error";
  return null;
}
