"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Icon } from "@devdigest/ui";
import { DocumentPath } from "@/components/context-document/DocumentPath";
import { DocumentTypeBadge } from "@/components/context-document/DocumentTypeBadge";
import type { ContextRow } from "../../helpers";
import { s } from "../../styles";

export function InheritedRow({
  row,
  iconPreview,
  onPreview,
}: {
  row: ContextRow;
  iconPreview: boolean;
  onPreview: () => void;
}) {
  const t = useTranslations("context");
  const { path, status } = row;
  const skills = (row.inheritedFrom ?? []).join(", ");
  return (
    <li aria-label={t("row.inheritedLabel", { path, skills })} style={s.row(true, false)}>
      <span style={s.handle(false)} aria-hidden="true">
        <Icon.CornerDownRight size={15} />
      </span>
      <span style={s.path(true)}>
        <DocumentPath path={path} />
      </span>
      <span style={s.note}>{t("row.inherited", { skills })}</span>
      {status !== "ok" && (
        <Badge color="var(--warn)" bg="var(--warn-bg)">
          {t(status === "missing" ? "row.missing" : "row.tooLarge")}
        </Badge>
      )}
      <DocumentTypeBadge type={row.type} />
      {status !== "missing" && (
        <Button
          kind="ghost"
          size="sm"
          icon="Eye"
          aria-label={t("row.previewLabel", { path })}
          title={t("row.preview")}
          onClick={onPreview}
        >
          {iconPreview ? null : t("row.preview")}
        </Button>
      )}
    </li>
  );
}
