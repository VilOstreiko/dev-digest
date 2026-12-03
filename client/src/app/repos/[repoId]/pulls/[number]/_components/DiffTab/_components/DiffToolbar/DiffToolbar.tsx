"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel, Button } from "@devdigest/ui";
import { s } from "./styles";

export type DiffOrder = "smart" | "original";

const ORDERS = ["smart", "original"] as const satisfies readonly DiffOrder[];

export function DiffToolbar({
  filesCount,
  additions,
  deletions,
  order,
  onOrderChange,
  reviewRun,
  groupingFailed,
  toggleCount,
  showComments,
  onToggleComments,
}: {
  filesCount: number;
  additions: number;
  deletions: number;
  order: DiffOrder;
  onOrderChange: (order: DiffOrder) => void;
  reviewRun: boolean;
  groupingFailed: boolean;
  toggleCount: number;
  showComments: boolean;
  onToggleComments: () => void;
}) {
  const t = useTranslations("prReview");
  return (
    <>
      <SectionLabel
        icon="Code"
        right={
          toggleCount > 0 ? (
            <Button
              kind="ghost"
              size="sm"
              icon={showComments ? "EyeOff" : "Eye"}
              onClick={onToggleComments}
            >
              {showComments ? t("smartDiff.hideComments") : t("smartDiff.showComments")} ({toggleCount})
            </Button>
          ) : undefined
        }
      >
        {t("smartDiff.sectionLabel")}
      </SectionLabel>
      <div style={s.bar}>
        <span style={s.summary}>
          {t("smartDiff.summary", { count: filesCount })} ·{" "}
          <span className="tnum" style={s.additions}>+{additions}</span>{" "}
          <span className="tnum" style={s.deletions}>−{deletions}</span>
        </span>
        {!reviewRun && <span style={s.hint}>{t("smartDiff.reviewNotRun")}</span>}
        {groupingFailed && <span style={s.hint}>{t("smartDiff.groupFallback")}</span>}
        <div role="group" aria-label={t("smartDiff.orderLabel")} style={s.segment}>
          {ORDERS.map((o) => (
            <button
              key={o}
              type="button"
              aria-pressed={order === o}
              onClick={() => onOrderChange(o)}
              style={s.segmentItem(order === o)}
            >
              {t(o === "smart" ? "smartDiff.smartOrder" : "smartDiff.originalOrder")}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
