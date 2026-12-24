/* FileCard — one collapsible file: header (path, +/- stat, comment count,
   findings dot) and, when open, its lines plus anything outside the patch. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import type { PrFile } from "@/lib/types";
import { AUTO_EXPAND_MAX_LINES } from "../constants";
import { parsePatch, type Line } from "../helpers";
import {
  buildThreads,
  keysForLine,
  partitionThreads,
  type CommentThread,
  type DiffCommentApi,
} from "../comments";
import { partitionFindings, type DiffFindingApi } from "../findings";
import { type DiffTarget } from "../target";
import { s, chevronFor, findingDot } from "../styles";
import { CodeLine } from "../CodeLine";
import { OutdatedComments } from "../OutdatedComments";
import { UnmatchedFindings } from "../UnmatchedFindings";

/** Threads anchored to a given parsed line (RIGHT=new, LEFT=old). */
function threadsForLine(ln: Line, matched: Map<string, CommentThread[]>): CommentThread[] {
  if (matched.size === 0) return [];
  const out: CommentThread[] = [];
  for (const key of keysForLine(ln)) {
    const list = matched.get(key);
    if (list) out.push(...list);
  }
  return out;
}

function findingsForLine(ln: Line, matched: Map<string, FindingRecord[]>): FindingRecord[] {
  if (matched.size === 0) return [];
  return keysForLine(ln).flatMap((key) => matched.get(key) ?? []);
}

export function FileCard({
  file,
  commenting,
  findings,
  defaultOpen,
  target,
  onTargetShown,
}: {
  file: PrFile;
  commenting?: DiffCommentApi;
  findings?: DiffFindingApi;
  defaultOpen?: boolean;
  target?: DiffTarget;
  onTargetShown?: () => void;
}) {
  const t = useTranslations("shell");
  const [open, setOpen] = React.useState(
    defaultOpen ?? (file.additions ?? 0) + (file.deletions ?? 0) <= AUTO_EXPAND_MAX_LINES
  );
  const lines = React.useMemo(() => parsePatch(file.patch), [file.patch]);
  const cardRef = React.useRef<HTMLDivElement>(null);
  const targetRowRef = React.useRef<HTMLDivElement>(null);
  const targetIndex =
    target?.line != null ? lines.findIndex((ln) => ln.kind !== "del" && ln.newNo === target.line) : -1;

  React.useEffect(() => {
    if (!target) return;
    (targetRowRef.current ?? cardRef.current)?.scrollIntoView({ behavior: "instant", block: "start" });
    onTargetShown?.();
  }, [target, onTargetShown]);

  // Group this file's comments into threads, then split into ones we can anchor
  // to a rendered line vs. "outdated" (GitHub dropped the line / it's not here).
  const comments = commenting?.comments;
  const { matched, outdated } = React.useMemo(() => {
    if (!comments) return { matched: new Map<string, CommentThread[]>(), outdated: [] };
    const fileThreads = buildThreads(comments.filter((c) => c.path === file.path));
    const renderedKeys = new Set<string>();
    for (const ln of lines) for (const k of keysForLine(ln)) renderedKeys.add(k);
    return partitionThreads(fileThreads, renderedKeys);
  }, [comments, file.path, lines]);

  const allFindings = findings?.findings;
  const { matched: matchedFindings, unmatched: unmatchedFindings } = React.useMemo(() => {
    if (!allFindings) return { matched: new Map<string, FindingRecord[]>(), unmatched: [] };
    const renderedKeys = new Set<string>();
    for (const ln of lines) for (const k of keysForLine(ln)) renderedKeys.add(k);
    return partitionFindings(
      allFindings.filter((f) => f.file === file.path),
      renderedKeys,
    );
  }, [allFindings, file.path, lines]);
  const showFindings = !!findings && findings.show;
  const flagged = !!findings && findings.flaggedPaths.has(file.path);

  const commentCount = commenting
    ? commenting.comments.filter((c) => c.path === file.path).length
    : 0;

  return (
    <div ref={cardRef} style={s.fileCard}>
      <div onClick={() => setOpen((o) => !o)} style={s.fileHeader}>
        <Icon.ChevronRight size={13} style={chevronFor(open)} />
        <Icon.FileText size={14} style={s.fileIcon} />
        <span className="mono" style={s.filePath}>
          {file.path}
        </span>
        <span className="mono tnum" style={s.fileStat}>
          <span style={s.addText}>+{file.additions}</span>{" "}
          <span style={s.delText}>−{file.deletions}</span>
        </span>
        {flagged && (
          <span
            role="img"
            aria-label={t("diffViewer.hasFindings")}
            title={t("diffViewer.hasFindings")}
            style={findingDot}
          />
        )}
        {commentCount > 0 && (
          <span
            style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "var(--text-muted)" }}
          >
            <Icon.MessageSquare size={12} />
            {commentCount}
          </span>
        )}
      </div>
      {open && (
        <div style={s.fileBody}>
          {lines.length === 0 ? (
            <div style={s.noDiff}>{t("diffViewer.noDiffText")}</div>
          ) : (
            lines.map((ln, i) => (
              <CodeLine
                key={i}
                ref={i === targetIndex ? targetRowRef : undefined}
                ln={ln}
                path={file.path}
                threads={threadsForLine(ln, matched)}
                commenting={commenting}
                findings={showFindings ? findingsForLine(ln, matchedFindings) : []}
                renderFinding={findings?.renderFinding}
              />
            ))
          )}
          {commenting && commenting.showComments && <OutdatedComments threads={outdated} />}
          {findings && showFindings && (
            <UnmatchedFindings findings={unmatchedFindings} renderFinding={findings.renderFinding} />
          )}
        </div>
      )}
    </div>
  );
}
