"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Icon, ProgressBar } from "@devdigest/ui";
import type { ConventionCandidate, ConventionStatus } from "@devdigest/shared";
import { EvidenceBlock } from "../EvidenceBlock";
import { VISIBLE_EVIDENCE } from "./constants";
import { confidenceColor, confidencePercent } from "./helpers";
import { s } from "./styles";

export function ConventionCard({
  candidate,
  repoFullName,
  busy,
  onStatus,
  onSaveRule,
  onRemoveEvidence,
}: {
  candidate: ConventionCandidate;
  repoFullName: string;
  busy?: boolean;
  onStatus: (status: ConventionStatus) => void;
  onSaveRule: (rule: string) => Promise<void>;
  onRemoveEvidence: (evidenceId: string) => void;
}) {
  const t = useTranslations("conventions");
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(candidate.rule);
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [expanded, setExpanded] = React.useState(false);

  const { status } = candidate;
  const percent = confidencePercent(candidate.confidence);
  const visible = expanded ? candidate.evidence : candidate.evidence.slice(0, VISIBLE_EVIDENCE);
  const hidden = candidate.evidence.length - visible.length;
  const canRemove = candidate.evidence.length > 1;

  const startEdit = () => {
    setDraft(candidate.rule);
    setError(null);
    setEditing(true);
  };

  const save = async () => {
    const rule = draft.trim();
    if (!rule || rule === candidate.rule) {
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      await onSaveRule(rule);
      setEditing(false);
      setError(null);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t("card.updateFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <article style={s.card(status)} aria-label={candidate.rule}>
      <div style={s.main}>
        {editing ? (
          <>
            <div style={s.editRow}>
              <input
                autoFocus
                aria-label={t("card.ruleLabel")}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void save();
                  if (e.key === "Escape") setEditing(false);
                }}
                style={s.ruleInput}
              />
              <Button size="sm" kind="primary" onClick={() => void save()} loading={saving}>
                {t("card.save")}
              </Button>
              <Button size="sm" kind="ghost" onClick={() => setEditing(false)}>
                {t("card.cancel")}
              </Button>
            </div>
            {error && <span style={s.error}>{error}</span>}
          </>
        ) : (
          <div style={s.ruleRow}>
            <h3 style={s.rule(status === "rejected")}>{candidate.rule}</h3>
            <button
              type="button"
              style={s.editBtn}
              onClick={startEdit}
              aria-label={t("card.editRule")}
              title={t("card.editRule")}
            >
              <Icon.Edit size={14} />
            </button>
          </div>
        )}

        <div style={s.evidenceList}>
          {visible.map((e) => (
            <EvidenceBlock
              key={e.id}
              evidence={e}
              repoFullName={repoFullName}
              onRemove={canRemove ? () => onRemoveEvidence(e.id) : undefined}
            />
          ))}
          {candidate.evidence.length > VISIBLE_EVIDENCE && (
            <button type="button" style={s.moreBtn} onClick={() => setExpanded((v) => !v)}>
              {expanded ? t("card.evidence.showLess") : t("card.evidence.showMore", { count: hidden })}
            </button>
          )}
        </div>

        <div style={s.confidenceRow}>
          <span>{t("card.confidence")}</span>
          <div style={s.confidenceBar}>
            <ProgressBar value={percent} color={confidenceColor(candidate.confidence)} />
          </div>
          <span className="mono tnum" style={s.confidenceValue}>
            {percent}%
          </span>
        </div>
      </div>

      <div style={s.actions}>
        {status === "rejected" ? (
          <Button kind="secondary" icon="RefreshCw" full disabled={busy} onClick={() => onStatus("pending")}>
            {t("card.undo")}
          </Button>
        ) : (
          <>
            <Button
              kind={status === "accepted" ? "primary" : "secondary"}
              icon="Check"
              full
              disabled={busy}
              aria-pressed={status === "accepted"}
              onClick={() => onStatus(status === "accepted" ? "pending" : "accepted")}
            >
              {status === "accepted" ? t("card.accepted") : t("card.accept")}
            </Button>
            <Button kind="ghost" icon="X" full disabled={busy} onClick={() => onStatus("rejected")}>
              {t("card.reject")}
            </Button>
          </>
        )}
      </div>
    </article>
  );
}
