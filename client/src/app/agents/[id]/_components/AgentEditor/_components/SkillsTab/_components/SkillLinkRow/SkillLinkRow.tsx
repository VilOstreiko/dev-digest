"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Checkbox, Icon } from "@devdigest/ui";
import type { LinkedSkill } from "@devdigest/shared";
import { skillTint, skillTypeColor } from "@/lib/skill-format";
import { s } from "./styles";

export function SkillLinkRow({
  link,
  draggable,
  dragOver,
  onToggle,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: {
  link: LinkedSkill;
  draggable: boolean;
  dragOver?: boolean;
  onToggle: (enabled: boolean) => void;
  onDragStart?: () => void;
  onDragOver?: () => void;
  onDrop?: () => void;
  onDragEnd?: () => void;
}) {
  const t = useTranslations("agents");
  const tSkills = useTranslations("skills");
  const color = skillTypeColor(link.skill.type);
  const active = link.enabled && link.skill.enabled;
  return (
    <div
      data-testid={`skill-row-${link.skill.name}`}
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer?.setData("text/plain", link.skill_id);
        onDragStart?.();
      }}
      onDragOver={(e) => {
        e.preventDefault();
        onDragOver?.();
      }}
      onDrop={(e) => {
        e.preventDefault();
        onDrop?.();
      }}
      onDragEnd={onDragEnd}
      style={s.row(active, !!dragOver)}
    >
      <span style={s.handle(draggable)} aria-label={t("skills.drag")} title={t("skills.drag")}>
        <Icon.Menu size={15} />
      </span>
      <Checkbox checked={link.enabled} onChange={onToggle} />
      <span className="mono" style={s.name} title={link.skill.description}>
        {link.skill.name}
      </span>
      {!link.skill.enabled && <span style={s.globallyOff}>{t("skills.globallyOff")}</span>}
      <Badge color={color} bg={skillTint(color)}>
        {tSkills(`type.${link.skill.type}`)}
      </Badge>
    </div>
  );
}
