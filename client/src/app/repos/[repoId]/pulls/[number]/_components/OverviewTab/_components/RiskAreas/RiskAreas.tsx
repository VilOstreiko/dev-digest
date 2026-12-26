"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, SectionLabel, Skeleton } from "@devdigest/ui";
import type { BriefRisk } from "@devdigest/shared";
import type { DiffTarget } from "@/components/diff-viewer";
import { SEVERITY_META, parseFileRef } from "./helpers";
import { s } from "./styles";

export function RiskAreas({
  risks,
  generating,
  onOpenFile,
}: {
  risks: BriefRisk[];
  generating: boolean;
  onOpenFile: (target: DiffTarget) => void;
}) {
  const t = useTranslations("brief");

  return (
    <div>
      <SectionLabel icon="AlertTriangle">{t("risk.title")}</SectionLabel>
      {generating ? (
        <Skeleton height={90} />
      ) : risks.length === 0 ? (
        <div style={s.empty}>{t("noRisks")}</div>
      ) : (
        <ul style={s.list}>
          {risks.map((risk, i) => (
            <RiskRow key={`${i}-${risk.title}`} risk={risk} onOpenFile={onOpenFile} />
          ))}
        </ul>
      )}
    </div>
  );
}

function RiskRow({
  risk,
  onOpenFile,
}: {
  risk: BriefRisk;
  onOpenFile: (target: DiffTarget) => void;
}) {
  const t = useTranslations("brief");
  const [open, setOpen] = React.useState(false);
  const meta = SEVERITY_META[risk.severity];
  const SeverityIcon = Icon[meta.icon];
  const [firstRef, ...otherRefs] = risk.file_refs;

  return (
    <li style={s.item}>
      <div style={s.box}>
        <div style={s.main}>
          <div style={s.titleLine}>
            <span role="img" aria-label={t(`risk.severity.${risk.severity}`)} style={s.icon(meta.color)}>
              <SeverityIcon size={14} />
            </span>
            <span style={s.title}>{risk.title}</span>
          </div>
          {firstRef && <FileRef value={firstRef} onOpenFile={onOpenFile} />}
        </div>
        <button
          type="button"
          style={s.expand}
          aria-expanded={open}
          aria-label={t("risk.details", { title: risk.title })}
          onClick={() => setOpen((v) => !v)}
        >
          <Icon.ChevronDown size={14} aria-hidden style={s.chevron(open)} />
        </button>
      </div>
      {open && (
        <div style={s.details}>
          <p style={s.explanation}>{risk.explanation}</p>
          {otherRefs.map((ref, i) => (
            <FileRef key={`${i}-${ref}`} value={ref} onOpenFile={onOpenFile} />
          ))}
        </div>
      )}
    </li>
  );
}

function FileRef({
  value,
  onOpenFile,
}: {
  value: string;
  onOpenFile: (target: DiffTarget) => void;
}) {
  return (
    <button
      type="button"
      className="mono"
      style={s.fileRef}
      onClick={() => onOpenFile(parseFileRef(value))}
    >
      {value}
    </button>
  );
}
