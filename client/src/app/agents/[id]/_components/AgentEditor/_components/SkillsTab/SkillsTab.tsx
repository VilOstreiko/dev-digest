"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import type { Agent, LinkedSkill } from "@devdigest/shared";
import { useAgentSkills, useSetAgentSkills } from "@/lib/hooks/agents";
import { useSkills } from "@/lib/hooks/skills";
import { SkillLinkRow } from "./_components/SkillLinkRow";
import { buildRows, filterLinks, moveItem, rowsKey, toLinksPayload } from "./helpers";
import { s } from "./styles";

export function SkillsTab({ agent }: { agent: Agent }) {
  const t = useTranslations("agents");
  const { data: links, isLoading, isError, refetch } = useAgentSkills(agent.id);
  const { data: allSkills, isLoading: skillsLoading } = useSkills();
  const setSkills = useSetAgentSkills();
  const [rows, setRows] = React.useState<LinkedSkill[]>([]);
  const [query, setQuery] = React.useState("");
  const [dragFrom, setDragFrom] = React.useState<number | null>(null);
  const [dragOver, setDragOver] = React.useState<number | null>(null);

  const serverRows = React.useMemo(
    () => (links && allSkills ? buildRows(agent.id, links, allSkills) : undefined),
    [agent.id, links, allSkills],
  );

  const serverKey = serverRows ? rowsKey(serverRows) : "";
  React.useEffect(() => {
    if (serverRows) setRows(serverRows);
  }, [serverKey]);

  const commit = (next: LinkedSkill[]) => {
    setRows(next);
    setSkills.mutate(
      { agentId: agent.id, links: toLinksPayload(next) },
      { onError: () => serverRows && setRows(serverRows) },
    );
  };

  const filtering = query.trim().length > 0;
  const visible = filterLinks(rows, query);
  const enabledCount = rows.filter((r) => r.enabled).length;

  const drop = (to: number) => {
    if (dragFrom !== null && dragFrom !== to) commit(moveItem(rows, dragFrom, to));
    setDragFrom(null);
    setDragOver(null);
  };

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t("skills.title")}</h2>
        <Badge color="var(--accent)" bg="color-mix(in srgb, var(--accent) 14%, transparent)">
          {t("skills.enabledCount", { linked: enabledCount, total: rows.length })}
        </Badge>
        <div style={s.filter}>
          <Icon.Search size={13} style={s.filterIcon} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("skills.filterPlaceholder")}
            aria-label={t("skills.filterPlaceholder")}
            style={s.filterInput}
          />
        </div>
      </div>
      <p style={s.hint}>{t("skills.orderHint")}</p>

      {(isLoading || skillsLoading) && <Skeleton height={56} />}
      {isError && <ErrorState body={t("skills.loadError")} onRetry={() => refetch()} />}
      {!isLoading && !isError && rows.length === 0 && <div style={s.empty}>{t("skills.empty")}</div>}
      {rows.length > 0 && visible.length === 0 && <div style={s.empty}>{t("skills.noMatch")}</div>}

      <div>
        {visible.map((link) => {
          const index = rows.indexOf(link);
          return (
            <SkillLinkRow
              key={link.skill_id}
              link={link}
              draggable={!filtering}
              dragOver={dragOver === index && dragFrom !== index}
              onToggle={(enabled) =>
                commit(rows.map((r) => (r.skill_id === link.skill_id ? { ...r, enabled } : r)))
              }
              onDragStart={() => setDragFrom(index)}
              onDragOver={() => setDragOver(index)}
              onDrop={() => drop(index)}
              onDragEnd={() => {
                setDragFrom(null);
                setDragOver(null);
              }}
            />
          );
        })}
      </div>

    </div>
  );
}
