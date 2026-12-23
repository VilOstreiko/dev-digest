"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon, SectionLabel, Skeleton } from "@devdigest/ui";
import type { ReviewFocusItem } from "@devdigest/shared";
import type { DiffTarget } from "@/components/diff-viewer";
import { s } from "./styles";

export function ReviewFocus({
  items,
  generating,
  onOpenFile,
}: {
  items: ReviewFocusItem[];
  generating: boolean;
  onOpenFile: (target: DiffTarget) => void;
}) {
  const t = useTranslations("brief");

  return (
    <section style={s.card} aria-label={t("focus.title")}>
      <SectionLabel>
        <span style={s.heading}>
          <Icon.ListChecks size={14} aria-hidden style={s.headingIcon} />
          {t("focus.title")}
          {!generating && items.length > 0 && (
            <Badge color="var(--accent-text)" bg="var(--accent-bg)">
              {items.length}
            </Badge>
          )}
        </span>
      </SectionLabel>
      {generating ? (
        <Skeleton height={90} />
      ) : items.length === 0 ? (
        <div style={s.empty}>{t("focus.empty")}</div>
      ) : (
        <ol style={s.list}>
          {items.map((item, i) => (
            <li key={`${i}-${item.file}:${item.line}`} style={s.item}>
              <span aria-hidden style={s.marker}>
                ▸
              </span>
              <div style={s.text}>
                <button
                  type="button"
                  className="mono"
                  style={s.fileRef}
                  onClick={() => onOpenFile({ path: item.file, line: item.line })}
                >
                  {`${item.file}:${item.line}`}
                </button>
                <span style={s.reason}>— {item.reason}</span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
