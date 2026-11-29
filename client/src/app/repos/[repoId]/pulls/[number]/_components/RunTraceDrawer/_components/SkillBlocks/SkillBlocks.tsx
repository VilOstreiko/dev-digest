"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { PromptAssembly } from "@devdigest/shared";
import { PROMPT_COLORS } from "../../constants";
import { PromptBlock } from "../PromptBlock";
import { s } from "./styles";

export function SkillBlocks({ assembly }: { assembly: PromptAssembly }) {
  const t = useTranslations("runs");
  const blocks = assembly.skill_blocks ?? [];
  if (blocks.length === 0) {
    return assembly.skills != null ? (
      <PromptBlock label={t("trace.prompt.skills")} text={assembly.skills} color={PROMPT_COLORS.skills} />
    ) : null;
  }
  const total = assembly.skills_tokens ?? blocks.reduce((sum, b) => sum + b.tokens, 0);
  return (
    <div style={s.wrap} data-testid="skill-blocks">
      <div style={s.header}>
        <span style={s.dot} />
        <span style={s.title}>{t("trace.prompt.skillsTitle", { count: blocks.length, tokens: total })}</span>
      </div>
      <div style={s.list}>
        {blocks.map((b, i) => (
          <PromptBlock
            key={`${b.name}-${i}`}
            label={t("trace.prompt.skillBlock", { name: b.name, version: b.version, tokens: b.tokens })}
            text={b.text}
            color={PROMPT_COLORS.skills}
          />
        ))}
      </div>
    </div>
  );
}
