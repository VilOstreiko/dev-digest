"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Icon, SectionLabel, Skeleton } from "@devdigest/ui";
import { useBlastRadius } from "@/lib/hooks/blast";
import { BlastGraph } from "./_components/BlastGraph";
import { BlastTree } from "./_components/BlastTree";
import { SKELETON_HEIGHT, VIEWS, type BlastView } from "./constants";
import { blastStats, canResync, hasAnyCallers } from "./helpers";
import { s } from "./styles";
import { useBlastResync } from "./useBlastResync";

interface BlastRadiusCardProps {
  prId: string | null;
  repoId: string;
  repoFullName: string | null;
}

export function BlastRadiusCard({ prId, repoId, repoFullName }: BlastRadiusCardProps) {
  const t = useTranslations("blast");
  const id = prId ?? "";
  const { data, isLoading, isError, refetch } = useBlastRadius(id);
  const resync = useBlastResync(repoId, id);
  const [view, setView] = React.useState<BlastView>("tree");

  if (!prId) return null;

  const title = t("title");

  if (isLoading) {
    return (
      <section>
        <SectionLabel icon="Target">{title}</SectionLabel>
        <Skeleton height={SKELETON_HEIGHT} />
      </section>
    );
  }

  if (isError || !data) {
    return (
      <section>
        <SectionLabel icon="Target">{title}</SectionLabel>
        <div style={s.card}>
          <div style={s.stateBody}>
            <span style={s.stateText}>{t("error")}</span>
            <Button kind="secondary" size="sm" icon="RefreshCw" onClick={() => refetch()}>
              {t("retry")}
            </Button>
          </div>
        </div>
      </section>
    );
  }

  const stats = blastStats(data.changed_symbols, data.downstream);
  const withData = data.downstream.length > 0;
  const reason = data.reason;
  const badge =
    data.degraded && reason ? (
      <div style={s.stateBody}>
        <Badge color="var(--warn)" icon="AlertTriangle">
          {t(`reason.${reason}`)}
        </Badge>
        {canResync(reason) && (
          <Button
            kind="secondary"
            size="sm"
            icon="RefreshCw"
            loading={resync.isStarting || resync.phase === "pending"}
            disabled={resync.isStarting || resync.phase === "pending"}
            onClick={resync.start}
          >
            {resync.phase === "pending" ? t("resync.pending") : t("resync.action")}
          </Button>
        )}
      </div>
    ) : null;
  const resyncNote =
    resync.phase === "timeout" ? (
      <div style={s.warnNote} role="status">
        {t("resync.timeout")}
      </div>
    ) : resync.phase === "unavailable" ? (
      <div style={s.warnNote} role="status">
        {t("resync.unavailable")}
      </div>
    ) : null;
  const showBody = !data.degraded || !reason || withData;

  const toggles = (
    <div style={s.segmented}>
      {VIEWS.map((v) => (
        <Button
          key={v}
          kind={view === v ? "primary" : "secondary"}
          size="sm"
          aria-pressed={view === v}
          onClick={() => setView(v)}
        >
          {t(`view.${v}`)}
        </Button>
      ))}
    </div>
  );

  return (
    <section>
      <SectionLabel icon="Target" right={toggles}>
        {title}
      </SectionLabel>
      <div style={s.card}>
        <div style={s.stack}>
          {badge}
          {resyncNote}
          {showBody && (
            <>
              <div style={s.stats}>
                <span style={s.stat}>
                  <Icon.Code size={14} aria-hidden />
                  <span style={s.statValue}>{stats.symbols}</span> {t("stat.symbols", { count: stats.symbols })}
                </span>
                <span style={s.stat}>
                  <Icon.CornerDownRight size={14} aria-hidden />
                  <span style={s.statValue}>{stats.callers}</span> {t("stat.callers", { count: stats.callers })}
                </span>
                <span style={s.stat}>
                  <Icon.Globe size={14} aria-hidden />
                  <span style={s.statValue}>{stats.endpoints}</span> {t("stat.endpoints", { count: stats.endpoints })}
                </span>
                <span style={s.stat}>
                  <Icon.Clock size={14} aria-hidden />
                  <span style={s.statValue}>{stats.crons}</span> {t("stat.crons", { count: stats.crons })}
                </span>
              </div>
              {data.changed_symbols.length === 0 ? (
                <div style={s.note}>{t("noSymbols")}</div>
              ) : !hasAnyCallers(data.downstream) ? (
                <div style={s.note}>{t("noDownstream", { count: stats.symbols })}</div>
              ) : view === "tree" ? (
                <BlastTree
                  downstream={data.downstream}
                  repoFullName={repoFullName}
                  indexedSha={data.indexed_sha}
                />
              ) : (
                <BlastGraph
                  downstream={data.downstream}
                  repoFullName={repoFullName}
                  indexedSha={data.indexed_sha}
                />
              )}
            </>
          )}
          {data.unindexed_symbols.length > 0 && (
            <div style={s.note}>
              {t("unindexed", { names: data.unindexed_symbols.map((u) => u.name).join(", ") })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
