"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, EmptyState, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import type { ContextDocumentList, InheritedDocument, SkillContext } from "@devdigest/shared";
import { isRepoNotCloned } from "@/lib/hooks/project-context";
import { moveItem } from "@/lib/move-item";
import { DocumentPreviewDrawer } from "./_components/DocumentPreviewDrawer";
import { DocumentRow } from "./_components/DocumentRow";
import { InheritedRow } from "./_components/InheritedRow";
import { WARNING_TOKENS, buildRows, filterRows, isOverWarning, togglePath, totalTokens } from "./helpers";
import { s } from "./styles";

export interface PanelQuery<T> {
  data?: T;
  error: unknown;
  refetch: () => unknown;
}

interface PanelProps {
  repoId: string;
  variant: "agent" | "skill";
  title: string;
  hint: string;
  list: PanelQuery<ContextDocumentList>;
  attached: PanelQuery<SkillContext & { inherited?: InheritedDocument[] }>;
  onSave: (paths: string[], options: { onSettled: (data: unknown, error: unknown) => void }) => void;
}

export function ContextDocumentsPanel(props: PanelProps) {
  const t = useTranslations("context");
  const { list, attached } = props;
  const retry = () => {
    list.refetch();
    attached.refetch();
  };

  if (list.data && attached.data) {
    return <LoadedPanel {...props} documents={list.data} saved={attached.data} />;
  }
  const error = list.error ?? attached.error;
  if (!error) return <Skeleton height={56} />;
  if (!isRepoNotCloned(error)) return <ErrorState body={t("panel.loadError")} onRetry={retry} />;
  return (
    <div style={s.wrap}>
      <EmptyState icon="Folder" title={t("notCloned.title")} body={t("notCloned.body")} />
      <div style={{ textAlign: "center" }}>
        <Button kind="secondary" icon="RefreshCw" onClick={retry}>
          {t("notCloned.check")}
        </Button>
      </div>
    </div>
  );
}

function LoadedPanel({
  repoId,
  variant,
  title,
  hint,
  onSave,
  documents,
  saved,
}: PanelProps & {
  documents: ContextDocumentList;
  saved: SkillContext & { inherited?: InheritedDocument[] };
}) {
  const t = useTranslations("context");
  const [draft, setDraft] = React.useState<string[] | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [dragFrom, setDragFrom] = React.useState<string | null>(null);
  const [dragOver, setDragOver] = React.useState<string | null>(null);
  const [previewPath, setPreviewPath] = React.useState<string | null>(null);
  const listRef = React.useRef<HTMLUListElement>(null);
  const movedPath = React.useRef<string | null>(null);
  const closePreview = React.useCallback(() => setPreviewPath(null), []);

  const paths = draft ?? saved.documents.map((d) => d.path);
  const rows = buildRows(documents.documents, saved.documents, paths, saved.inherited);
  const visible = filterRows(rows, query);
  const total = totalTokens(rows);
  const preview = rows.find((r) => r.path === previewPath);
  const iconPreview = variant === "skill";

  React.useLayoutEffect(() => {
    if (!movedPath.current) return;
    const handles = listRef.current?.querySelectorAll<HTMLElement>("[data-move-path]") ?? [];
    Array.from(handles)
      .find((el) => el.dataset.movePath === movedPath.current)
      ?.focus();
    movedPath.current = null;
  });

  const save = (next: string[]) => {
    setDraft(next);
    setFailed(false);
    onSave(next, {
      onSettled: (_data, error) => {
        setDraft(null);
        setFailed(!!error);
      },
    });
  };

  const move = (path: string, to: number) => {
    const from = paths.indexOf(path);
    if (from === to || to < 0 || to >= paths.length) return false;
    save(moveItem(paths, from, to));
    return true;
  };

  const endDrag = () => {
    setDragFrom(null);
    setDragOver(null);
  };

  const dragFor = (path: string) => ({
    over: dragOver === path && dragFrom !== path,
    onStart: () => setDragFrom(path),
    onOver: () => setDragOver(path),
    onDrop: () => {
      if (dragFrom) move(dragFrom, paths.indexOf(path));
      endDrag();
    },
    onEnd: endDrag,
  });

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{title}</h2>
        <Badge color="var(--accent)" bg="var(--accent-bg)">
          {variant === "agent"
            ? t("panel.attachedOfTotal", { attached: paths.length, total: rows.length })
            : t("panel.attachedCount", { count: paths.length })}
        </Badge>
        <div style={s.filter}>
          <Icon.Search size={13} style={s.filterIcon} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("panel.filterPlaceholder")}
            aria-label={t("panel.filterPlaceholder")}
            style={s.filterInput}
          />
        </div>
      </div>
      <p style={s.hint}>{hint}</p>

      <div aria-live="polite">
        {isOverWarning(total) && (
          <div style={s.warning}>
            <Icon.AlertTriangle size={14} />
            {t("panel.warning", { limit: WARNING_TOKENS })}
          </div>
        )}
      </div>
      {failed && (
        <div role="alert" style={s.saveError}>
          {t("panel.saveError")}
        </div>
      )}

      {rows.length === 0 && (
        <div style={s.message}>{t("panel.empty", { roots: documents.search_roots.join(", ") })}</div>
      )}
      {rows.length > 0 && visible.length === 0 && <div style={s.message}>{t("panel.noMatch")}</div>}

      <ul ref={listRef} aria-label={t("panel.listLabel")} style={s.list}>
        {visible.map((row) =>
          row.inheritedFrom ? (
            <InheritedRow
              key={row.path}
              row={row}
              iconPreview={iconPreview}
              onPreview={() => setPreviewPath(row.path)}
            />
          ) : (
            <DocumentRow
              key={row.path}
              row={row}
              iconPreview={iconPreview}
              drag={row.attached && !query ? dragFor(row.path) : undefined}
              onToggle={() => save(togglePath(paths, row.path))}
              onMove={(step) => {
                if (move(row.path, paths.indexOf(row.path) + step)) movedPath.current = row.path;
              }}
              onPreview={() => setPreviewPath(row.path)}
            />
          ),
        )}
      </ul>

      <div style={s.footer}>
        <span className="mono" style={s.total}>
          {t("panel.totalTokens", { count: total })}
        </span>
        <span style={s.note}>{t("panel.notUsed")}</span>
      </div>

      {preview && <DocumentPreviewDrawer repoId={repoId} row={preview} onClose={closePreview} />}
    </div>
  );
}
