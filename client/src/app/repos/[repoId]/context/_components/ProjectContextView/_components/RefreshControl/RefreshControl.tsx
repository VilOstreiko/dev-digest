"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { ResyncPhase } from "@/lib/hooks/repo-resync";
import { s } from "./styles";

export function RefreshControl({
  phase,
  refreshed,
  isStarting,
  isReady,
  onRefresh,
}: {
  phase: ResyncPhase;
  refreshed: boolean;
  isStarting: boolean;
  isReady: boolean;
  onRefresh: () => void;
}) {
  const t = useTranslations("context");
  const busy = isStarting || phase === "pending";
  const failed = !busy && (phase === "timeout" || phase === "failed" || phase === "unavailable");

  return (
    <div style={s.control}>
      <Button
        kind="tertiary"
        icon="RefreshCw"
        aria-label={t("refresh.action")}
        title={t("refresh.action")}
        loading={busy}
        disabled={!isReady}
        onClick={onRefresh}
      />
      <span aria-live="polite" style={failed ? s.failed : s.status}>
        {busy ? t("refresh.pending") : failed ? t("refresh.failed") : refreshed ? t("refresh.done") : ""}
      </span>
    </div>
  );
}
