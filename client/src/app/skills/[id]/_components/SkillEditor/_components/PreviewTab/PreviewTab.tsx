"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Markdown } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { approxTokens, renderSkillBlock } from "@/lib/skill-format";
import { s } from "./styles";

export function PreviewTab({ skill }: { skill: Skill }) {
  const t = useTranslations("skills");
  const block = renderSkillBlock(skill);
  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <div>
          <h2 style={s.h2}>{t("preview.title")}</h2>
          <p style={s.subtitle}>{t("preview.subtitle")}</p>
        </div>
        <span className="mono tnum" style={s.tokens}>
          {t("preview.tokens", { count: approxTokens(block) })}
        </span>
      </div>
      <div style={s.card}>
        <Markdown>{block}</Markdown>
      </div>
    </div>
  );
}
