"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { ContextDocument } from "@devdigest/shared";
import { DocumentPath } from "@/components/context-document/DocumentPath";
import { DocumentTypeBadge } from "@/components/context-document/DocumentTypeBadge";
import { s } from "./styles";

export function DocumentList({
  documents,
  selectedPath,
  onSelect,
}: {
  documents: ContextDocument[];
  selectedPath: string;
  onSelect: (path: string) => void;
}) {
  const t = useTranslations("context");

  return (
    <ul aria-label={t("page.listLabel")} style={s.list}>
      {documents.map((d) => {
        const selected = d.path === selectedPath;
        return (
          <li key={d.path}>
            <button
              type="button"
              aria-current={selected ? "true" : undefined}
              style={selected ? s.rowSelected : s.row}
              onClick={() => onSelect(d.path)}
            >
              <Icon.FileText size={14} style={selected ? s.iconSelected : s.icon} />
              <span style={s.path}>
                <DocumentPath path={d.path} />
              </span>
              <DocumentTypeBadge type={d.type} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
