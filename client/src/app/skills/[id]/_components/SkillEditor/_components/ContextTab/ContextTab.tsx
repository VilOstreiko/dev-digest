"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { Skill } from "@devdigest/shared";
import { ContextDocumentsPanel } from "@/components/context-documents";
import { useContextDocuments, useSaveSkillContext, useSkillContext } from "@/lib/hooks/project-context";
import { useActiveRepo } from "@/lib/repo-context";
import { s } from "./styles";

export function ContextTab({ skill }: { skill: Skill }) {
  const t = useTranslations("skills");
  const tContext = useTranslations("context");
  const repoId = useActiveRepo().activeRepo?.id;
  const list = useContextDocuments(repoId);
  const attached = useSkillContext(skill.id, repoId);
  const save = useSaveSkillContext(skill.id, repoId ?? "");

  if (!repoId) return <p style={s.noRepo}>{tContext("panel.noRepo")}</p>;

  return (
    <ContextDocumentsPanel
      key={`${skill.id}:${repoId}`}
      repoId={repoId}
      variant="skill"
      title={t("context.title")}
      hint={t("context.hint")}
      list={list}
      attached={attached}
      onSave={save.mutate}
    />
  );
}
