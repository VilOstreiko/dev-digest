"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { ConventionEvidence } from "@devdigest/shared";
import { githubBlobUrl } from "@/lib/github-urls";
import { COPIED_RESET_MS } from "./constants";
import { s } from "./styles";

export function EvidenceBlock({
  evidence,
  repoFullName,
  onRemove,
}: {
  evidence: ConventionEvidence;
  repoFullName: string;
  onRemove?: () => void;
}) {
  const t = useTranslations("conventions");
  const [copied, setCopied] = React.useState(false);
  const label = `${evidence.path}:${evidence.start_line}-${evidence.end_line}`;
  const href = githubBlobUrl(
    repoFullName,
    evidence.commit_sha,
    evidence.path,
    evidence.start_line,
    evidence.end_line,
  );

  const copy = () => {
    void navigator.clipboard?.writeText(evidence.snippet);
    setCopied(true);
    setTimeout(() => setCopied(false), COPIED_RESET_MS);
  };

  return (
    <div style={s.block}>
      <div style={s.head}>
        <a
          className="mono"
          href={href}
          target="_blank"
          rel="noreferrer"
          style={s.link}
          title={t("card.evidence.openOnGitHub", { path: evidence.path })}
        >
          {label}
        </a>
        <span style={s.actions}>
          <button
            type="button"
            style={s.iconBtn}
            onClick={copy}
            aria-label={copied ? t("card.evidence.copied") : t("card.evidence.copy")}
            title={copied ? t("card.evidence.copied") : t("card.evidence.copy")}
          >
            {copied ? <Icon.Check size={13} /> : <Icon.Copy size={13} />}
          </button>
          {onRemove && (
            <button
              type="button"
              style={s.iconBtn}
              onClick={onRemove}
              aria-label={t("card.evidence.remove")}
              title={t("card.evidence.remove")}
            >
              <Icon.Trash size={13} />
            </button>
          )}
        </span>
      </div>
      <pre className="mono" style={s.pre}>
        {evidence.snippet}
      </pre>
    </div>
  );
}
