"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Icon } from "@devdigest/ui";
import { DocumentPath } from "@/components/context-document/DocumentPath";
import { DocumentTypeBadge } from "@/components/context-document/DocumentTypeBadge";
import { MAX_DOCUMENT_BYTES, type ContextRow } from "../../helpers";
import { s } from "../../styles";

export interface RowDrag {
  over: boolean;
  onStart: () => void;
  onOver: () => void;
  onDrop: () => void;
  onEnd: () => void;
}

export function DocumentRow({
  row,
  iconPreview,
  drag,
  onToggle,
  onMove,
  onPreview,
}: {
  row: ContextRow;
  iconPreview: boolean;
  drag?: RowDrag;
  onToggle: () => void;
  onMove: (step: -1 | 1) => void;
  onPreview: () => void;
}) {
  const t = useTranslations("context");
  const reasonId = React.useId();
  const { path, attached, status } = row;
  const blocked = !attached && status === "too_large";
  const stale = attached && status !== "ok";
  return (
    <li
      draggable={!!drag}
      onDragStart={(e) => {
        e.dataTransfer?.setData("text/plain", path);
        drag?.onStart();
      }}
      onDragOver={(e) => {
        if (!drag) return;
        e.preventDefault();
        drag.onOver();
      }}
      onDrop={(e) => {
        e.preventDefault();
        drag?.onDrop();
      }}
      onDragEnd={drag?.onEnd}
      style={s.row(attached, !!drag?.over)}
    >
      <button
        type="button"
        data-move-path={path}
        aria-label={t("row.move", { path })}
        disabled={!drag}
        onKeyDown={(e) => {
          if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
          e.preventDefault();
          onMove(e.key === "ArrowUp" ? -1 : 1);
        }}
        style={s.handle(!!drag)}
      >
        <Icon.Menu size={15} />
      </button>
      <input
        type="checkbox"
        checked={attached}
        disabled={blocked}
        onChange={onToggle}
        aria-label={t("row.attach", { path })}
        aria-describedby={blocked ? reasonId : undefined}
        style={s.checkbox}
      />
      <span style={s.path(attached)}>
        <DocumentPath path={path} />
      </span>
      {blocked && (
        <span id={reasonId} style={s.note}>
          {t("row.sizeLimit", { kb: MAX_DOCUMENT_BYTES / 1024 })}
        </span>
      )}
      {stale && (
        <Badge color="var(--warn)" bg="var(--warn-bg)">
          {t(status === "missing" ? "row.missing" : "row.tooLarge")}
        </Badge>
      )}
      <DocumentTypeBadge type={row.type} />
      {stale && (
        <Button kind="ghost" size="sm" icon="Trash" aria-label={t("row.removeLabel", { path })} onClick={onToggle}>
          {t("row.remove")}
        </Button>
      )}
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
