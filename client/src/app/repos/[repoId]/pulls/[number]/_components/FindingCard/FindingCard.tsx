/* FindingCard — ported from findings.jsx (createElement → TSX).
   Severity icon+label, category, file:line (line only when inline), confidence,
   markdown rationale + suggestion, accept/dismiss actions. Accept/dismiss
   reflect persisted timestamps. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import {
  Icon,
  SEV,
  SeverityBadge,
  CategoryTag,
  MonoLink,
  ConfidenceNum,
  Button,
  IconBtn,
  Markdown,
  type Severity,
  type Category,
} from "@devdigest/ui";
import type { FindingRecord, FindingActionKind } from "@devdigest/shared";
import { SEV_COLOR, SEV_COLOR_FALLBACK } from "./constants";
import { lineLabel } from "@/lib/finding-location";
import { githubBlobUrl } from "../../../../../../../lib/github-urls";
import { s } from "./styles";

export function FindingCard({
  f,
  focused,
  defaultExpanded,
  onAction,
  pending,
  repoFullName,
  headSha,
  variant = "panel",
}: {
  f: FindingRecord;
  focused?: boolean;
  defaultExpanded?: boolean;
  onAction?: (action: FindingActionKind, reply?: string) => void;
  pending?: boolean;
  repoFullName?: string | null;
  headSha?: string | null;
  variant?: "panel" | "inline";
}) {
  const t = useTranslations("prReview");
  const inline = variant === "inline";
  const [expanded, setExpanded] = React.useState(defaultExpanded ?? (inline ? !f.dismissed_at : false));
  const sevColor = SEV_COLOR[f.severity] ?? SEV_COLOR_FALLBACK;
  const fileHref =
    repoFullName && headSha
      ? githubBlobUrl(repoFullName, headSha, f.file, f.start_line, f.end_line)
      : undefined;
  const accepted = !!f.accepted_at;
  const dismissed = !!f.dismissed_at;
  const muted = accepted || dismissed;
  const sev = SEV[f.severity as Severity] ?? SEV.INFO;
  const SevIcon = Icon[sev.icon];

  return (
    <div data-finding-id={f.id} style={s.card(!!focused, sevColor, muted)}>
      <div onClick={() => setExpanded((e) => !e)} style={inline ? s.headerInline : s.header}>
        <div style={s.badgeWrap}>
          {inline ? (
            <span style={s.sevTile(sev.c, sev.bg)}>
              <SevIcon size={13} />
            </span>
          ) : (
            <SeverityBadge severity={f.severity as Severity} compact />
          )}
        </div>
        <div style={s.headerMain}>
          <div style={inline ? s.titleRowInline : s.titleRow}>
            {inline && <span style={s.sevWord(sev.c)}>{sev.label}</span>}
            <span style={s.title(muted, dismissed)}>{f.title}</span>
            <CategoryTag category={f.category as Category} />
            {f.scope === "out" && <span style={s.outOfScopeTag}>{t("finding.outOfScope")}</span>}
            {accepted && <span style={s.acceptedTag}>{t("finding.accepted")}</span>}
            {dismissed && <span style={s.dismissedTag}>{t("finding.dismissed")}</span>}
          </div>
          {(!inline || expanded) && (
            <div style={inline ? s.metaRowInline : s.metaRow}>
              {inline ? (
                <span className="mono" style={s.lineInline}>
                  {t("smartDiff.findingLine", { line: lineLabel(f) })}
                </span>
              ) : (
                <MonoLink href={fileHref}>
                  {f.file}:{lineLabel(f)}
                </MonoLink>
              )}
              <ConfidenceNum value={f.confidence} />
            </div>
          )}
        </div>
        {inline ? (
          expanded && (
            <span onClick={(e) => e.stopPropagation()}>
              <IconBtn
                icon="X"
                label={t("smartDiff.collapseFinding")}
                size={24}
                onClick={() => setExpanded(false)}
              />
            </span>
          )
        ) : (
          <Icon.ChevronDown size={16} style={s.chevron(expanded)} />
        )}
      </div>

      {expanded && (
        <div style={inline ? s.bodyInline : s.body}>
          <div style={inline ? s.proseInline : s.prose}>
            <Markdown>{f.rationale}</Markdown>
          </div>
          {f.suggestion && inline && (
            <div style={s.fixBox}>
              <Icon.Lightbulb size={13} style={s.fixIcon} />
              <div style={s.fixMain}>
                <div style={s.fixLabel}>{t("finding.suggestedFix")}</div>
                <div style={s.fixProse}>
                  <Markdown>{f.suggestion}</Markdown>
                </div>
              </div>
            </div>
          )}
          {f.suggestion && !inline && (
            <div style={s.suggestionWrap}>
              <div style={s.suggestionLabel}>{t("finding.suggestedFix")}</div>
              <div style={s.prose}>
                <Markdown>{f.suggestion}</Markdown>
              </div>
            </div>
          )}

          <div style={inline ? s.actionsInline : s.actions}>
            <Button
              kind="secondary"
              size="sm"
              icon="Check"
              disabled={pending}
              active={accepted}
              onClick={() => onAction?.("accept")}
            >
              {t("finding.accept")}
            </Button>
            <Button
              kind="ghost"
              size="sm"
              icon="X"
              disabled={pending}
              active={dismissed}
              onClick={() => onAction?.("dismiss")}
            >
              {t("finding.dismiss")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
