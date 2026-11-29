"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Modal } from "@devdigest/ui";
import { lineDiff } from "./helpers";
import { s } from "./styles";

const MARK = { same: " ", add: "+", del: "-" } as const;

export function VersionDiffModal({
  fromVersion,
  toVersion,
  before,
  after,
  onClose,
}: {
  fromVersion: number;
  toVersion: number;
  before: string;
  after: string;
  onClose: () => void;
}) {
  const t = useTranslations("skills");
  const lines = lineDiff(before, after);
  const changed = lines.some((l) => l.kind !== "same");
  return (
    <Modal
      width={860}
      title={t("versions.diffTitle", { from: fromVersion, to: toVersion })}
      onClose={onClose}
      footer={
        <div style={s.footer}>
          <Button kind="secondary" onClick={onClose}>
            {t("versions.close")}
          </Button>
        </div>
      }
    >
      {changed ? (
        <pre className="mono" style={s.pre} data-testid="version-diff">
          {lines.map((l, i) => (
            <div key={i} style={s.line(l.kind)}>
              <span style={s.mark}>{MARK[l.kind]}</span>
              {l.text || " "}
            </div>
          ))}
        </pre>
      ) : (
        <div style={s.empty}>{t("versions.diffEmpty")}</div>
      )}
    </Modal>
  );
}
