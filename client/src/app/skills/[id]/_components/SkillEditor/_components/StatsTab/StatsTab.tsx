"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { BarRow, ErrorState, Icon, MetricCard, Skeleton } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { useSkillStats } from "@/lib/hooks/skills";
import { CATEGORY_COLORS } from "./constants";
import { s } from "./styles";

export function StatsTab({ skill }: { skill: Skill }) {
  const t = useTranslations("skills");
  const { data: stats, isLoading, isError, refetch } = useSkillStats(skill.id);

  if (isLoading) return <Skeleton height={120} />;
  if (isError || !stats) return <ErrorState body={t("stats.loadError")} onRetry={() => refetch()} />;

  const max = Math.max(1, ...stats.findings_by_category.map((c) => c.count));

  return (
    <div style={s.wrap}>
      <div style={s.metrics}>
        <MetricCard label={t("stats.usedBy")} value={stats.agents.length} suffix={` ${t("stats.agents", { count: stats.agents.length })}`} />
        <MetricCard label={t("stats.runs")} value={stats.runs_30d} />
        <MetricCard
          label={t("stats.acceptRate")}
          value={stats.accept_rate ?? "—"}
          suffix={stats.accept_rate == null ? undefined : "%"}
        />
        <MetricCard label={t("stats.findings")} value={stats.findings_30d} />
      </div>
      <div style={s.panels}>
        <section style={s.panel}>
          <div style={s.panelTitle}>
            <Icon.Cpu size={14} />
            {t("stats.agentsTitle")}
          </div>
          {stats.agents.length === 0 && <div style={s.muted}>{t("stats.noAgents")}</div>}
          {stats.agents.map((a) => (
            <div key={a.id} style={s.agentRow}>
              <Icon.Cpu size={14} style={s.agentIcon} />
              <span style={s.agentName}>{a.name}</span>
              {!a.enabled && <span style={s.muted}>{t("stats.linkDisabled")}</span>}
              <Link href={`/agents/${a.id}?tab=skills`} className="mono" style={s.open}>
                {t("stats.open")}
              </Link>
            </div>
          ))}
        </section>
        <section style={s.panel}>
          <div style={s.panelTitle}>
            <Icon.Tag size={14} />
            {t("stats.byCategory")}
          </div>
          {stats.findings_by_category.length === 0 ? (
            <div style={s.muted}>{t("stats.noFindings")}</div>
          ) : (
            <>
              {stats.findings_by_category.map((c, i) => (
                <BarRow
                  key={c.category}
                  label={c.category}
                  value={c.count}
                  max={max}
                  color={CATEGORY_COLORS[i % CATEGORY_COLORS.length]}
                  suffix={String(c.count)}
                />
              ))}
              <div style={s.decided}>
                {t("stats.decided", { accepted: stats.accepted, dismissed: stats.dismissed })}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
