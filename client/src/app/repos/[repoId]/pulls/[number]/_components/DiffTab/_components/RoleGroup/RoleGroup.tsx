"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { PrFile, SmartDiffRole } from "@devdigest/shared";
import {
  DiffViewer,
  type DiffCommentApi,
  type DiffFindingApi,
  type DiffTarget,
} from "@/components/diff-viewer";
import { ROLE_META } from "../../constants";
import { s } from "./styles";

export function RoleGroup({
  role,
  files,
  flaggedCount,
  commenting,
  findings,
  target,
  onTargetShown,
}: {
  role: SmartDiffRole;
  files: PrFile[];
  flaggedCount: number;
  commenting: DiffCommentApi;
  findings: DiffFindingApi;
  target?: DiffTarget | null;
  onTargetShown?: () => void;
}) {
  const t = useTranslations("prReview");
  const meta = ROLE_META[role];
  const [open, setOpen] = React.useState(
    () => !meta.collapsed || files.some((f) => f.path === target?.path),
  );
  if (files.length === 0) return null;

  return (
    <div style={s.wrap} data-role={role}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} style={s.header}>
        <Icon.ChevronRight size={13} style={s.chevron(open)} />
        <span style={s.swatch(meta.color)} />
        <span style={s.label}>{t(meta.labelKey)}</span>
        <span style={s.description}>{t(meta.descriptionKey)}</span>
        <span style={s.spacer} />
        {flaggedCount > 0 && (
          <span
            style={s.flagged}
            aria-label={t("smartDiff.filesWithFindings", { count: flaggedCount })}
            title={t("smartDiff.filesWithFindings", { count: flaggedCount })}
          >
            <span style={s.dot} />
            {flaggedCount}
          </span>
        )}
        <span style={s.count}>{t("smartDiff.filesCount", { count: files.length })}</span>
      </button>
      {open && (
        <DiffViewer
          files={files}
          commenting={commenting}
          findings={findings}
          defaultOpen={!meta.collapsed}
          target={target}
          onTargetShown={onTargetShown}
        />
      )}
    </div>
  );
}
