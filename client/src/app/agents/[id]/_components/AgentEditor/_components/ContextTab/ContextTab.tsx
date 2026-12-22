"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { Agent } from "@devdigest/shared";
import { ContextDocumentsPanel } from "@/components/context-documents";
import { useAgentContext, useContextDocuments, useSaveAgentContext } from "@/lib/hooks/project-context";
import { useActiveRepo } from "@/lib/repo-context";
import { s } from "./styles";

export function ContextTab({ agent }: { agent: Agent }) {
  const t = useTranslations("agents");
  const tContext = useTranslations("context");
  const repoId = useActiveRepo().activeRepo?.id;
  const list = useContextDocuments(repoId);
  const attached = useAgentContext(agent.id, repoId);
  const save = useSaveAgentContext(agent.id, repoId ?? "");

  if (!repoId) return <p style={s.noRepo}>{tContext("panel.noRepo")}</p>;

  return (
    <ContextDocumentsPanel
      key={`${agent.id}:${repoId}`}
      repoId={repoId}
      variant="agent"
      title={t("context.title")}
      hint={t("context.hint")}
      list={list}
      attached={attached}
      onSave={save.mutate}
    />
  );
}
