"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ErrorState, Icon, Skeleton } from "@devdigest/ui";
import { DocumentContent } from "@/components/context-document/DocumentContent";
import { DocumentPath } from "@/components/context-document/DocumentPath";
import { useContextDocument } from "@/lib/hooks/project-context";
import { s } from "./styles";

export function DocumentPane({ repoId, path }: { repoId: string; path: string }) {
  const t = useTranslations("context");
  const { data, error, refetch } = useContextDocument(repoId, path);

  return (
    <article>
      <header style={s.header}>
        <h1 style={s.title}>
          <DocumentPath path={path} />
        </h1>
        {data && (
          <div style={s.meta}>
            <span className="mono">{t("tokens", { count: data.tokens })}</span>
            <span style={s.agents}>
              <Icon.Cpu size={14} />
              {t("usedByAgents", { count: data.used_by_agents })}
            </span>
          </div>
        )}
      </header>
      <div style={s.body}>
        {data ? (
          <DocumentContent content={data.content} />
        ) : error ? (
          <ErrorState title={t("page.documentLoadError")} body={error.message} onRetry={() => refetch()} />
        ) : (
          <Skeleton height={200} />
        )}
      </div>
    </article>
  );
}
