"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon, Toggle } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { useDeleteSkill } from "@/lib/hooks/skills";
import { useToast } from "@/lib/toast";
import { skillSourceIcon, skillTint, skillTypeColor } from "@/lib/skill-format";
import { s } from "./styles";

export function SkillCard({
  skill,
  active,
  onClick,
  onToggle,
  onDeleted,
}: {
  skill: Skill;
  active?: boolean;
  onClick?: () => void;
  onToggle?: (enabled: boolean) => void;
  onDeleted?: () => void;
}) {
  const t = useTranslations("skills");
  const del = useDeleteSkill();
  const toast = useToast();
  const onDelete = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!window.confirm(t("detail.deleteConfirm", { name: skill.name }))) return;
    del.mutate(skill.id, {
      onSuccess: () => {
        toast.success(t("detail.deleted", { name: skill.name }));
        onDeleted?.();
      },
    });
  };
  const color = skillTypeColor(skill.type);
  const SourceIcon = Icon[skillSourceIcon(skill.source)];
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === "Enter") onClick?.();
      }}
      style={s.card(!!active, skill.enabled)}
    >
      <div style={s.headerRow}>
        <div style={s.iconBox(color)}>
          <Icon.Sparkles size={14} />
        </div>
        <span className="mono" style={s.name}>
          {skill.name}
        </span>
        {onToggle && (
          <div onClick={(e) => e.stopPropagation()} aria-label={t("card.toggleLabel")}>
            <Toggle on={skill.enabled} onChange={onToggle} size={14} />
          </div>
        )}
        <button
          type="button"
          onClick={onDelete}
          disabled={del.isPending}
          title={t("card.delete")}
          aria-label={t("card.delete")}
          style={s.deleteBtn(del.isPending)}
        >
          <Icon.Trash size={14} style={del.isPending ? s.spinning : undefined} />
        </button>
      </div>
      <div style={s.description}>{skill.description || t("card.noDescription")}</div>
      <div style={s.metaRow}>
        <Badge color={color} bg={skillTint(color)}>
          {t(`type.${skill.type}`)}
        </Badge>
        <span style={s.source}>
          <SourceIcon size={12} />
          {t(`source.${skill.source}`)}
        </span>
      </div>
      <div style={s.footer}>{t("card.agentCount", { count: skill.agent_count ?? 0 })}</div>
    </div>
  );
}
