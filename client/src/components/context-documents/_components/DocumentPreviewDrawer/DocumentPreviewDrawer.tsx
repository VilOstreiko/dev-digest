"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Drawer, Icon, Skeleton } from "@devdigest/ui";
import { DocumentContent } from "@/components/context-document/DocumentContent";
import { DocumentTypeBadge } from "@/components/context-document/DocumentTypeBadge";
import { useContextDocument } from "@/lib/hooks/project-context";
import type { ContextRow } from "../../helpers";
import { s } from "./styles";

export function DocumentPreviewDrawer({
  repoId,
  row,
  onClose,
}: {
  repoId: string;
  row: ContextRow;
  onClose: () => void;
}) {
  const t = useTranslations("context");
  const { data: doc, isError } = useContextDocument(repoId, row.path);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const state = row.inheritedFrom
    ? t("drawer.inherited", { skills: row.inheritedFrom.join(", ") })
    : t(row.attached ? "drawer.attached" : "drawer.notAttached");

  return (
    <Drawer
      width={620}
      onClose={onClose}
      title={
        <span style={s.title}>
          <Icon.FileText size={16} style={s.titleIcon} />
          <span className="mono" style={s.titlePath}>
            {row.path}
          </span>
        </span>
      }
      subtitle={
        doc && (
          <span style={s.meta}>
            <DocumentTypeBadge type={doc.type} />
            <span style={s.usedBy}>
              <Icon.Cpu size={13} />
              {t("usedByAgents", { count: doc.used_by_agents })}
            </span>
            <span className="mono">{t("tokens", { count: doc.tokens })}</span>
          </span>
        )
      }
    >
      <Badge icon={row.attached || row.inheritedFrom ? "Check" : undefined}>{state}</Badge>
      {!doc && !isError && <Skeleton height={200} style={s.card} />}
      {isError && !doc && (
        <div role="alert" style={s.error}>
          {t("drawer.loadError")}
        </div>
      )}
      {doc && (
        <div style={{ ...s.card, ...s.cardFrame }}>
          <DocumentContent content={doc.content} />
        </div>
      )}
    </Drawer>
  );
}
