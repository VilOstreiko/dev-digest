"use client";

import React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, SectionLabel, Skeleton } from "@devdigest/ui";
import { contextKeys, isRepoNotCloned, useContextDocuments } from "@/lib/hooks/project-context";
import { useRepoResync } from "@/lib/hooks/repo-resync";
import { DocumentList } from "./_components/DocumentList";
import { DocumentPane } from "./_components/DocumentPane";
import { RefreshControl } from "./_components/RefreshControl";
import { s } from "./styles";

export function ProjectContextView({ repoId }: { repoId: string }) {
  const t = useTranslations("context");
  const qc = useQueryClient();
  const { data, error, isFetching, refetch } = useContextDocuments(repoId);
  const [chosenPath, setChosenPath] = React.useState<string | null>(null);
  const [refreshed, setRefreshed] = React.useState(false);

  const onFinished = React.useCallback(() => {
    setRefreshed(true);
    qc.invalidateQueries({ queryKey: contextKeys.all });
  }, [qc]);
  const resync = useRepoResync(repoId, onFinished, contextKeys.all);

  if (isRepoNotCloned(error)) {
    return (
      <div style={s.state}>
        <EmptyState icon="Folder" title={t("notCloned.title")} body={t("notCloned.body")} />
        <Button icon="RefreshCw" loading={isFetching} onClick={() => refetch()}>
          {t("notCloned.check")}
        </Button>
      </div>
    );
  }

  if (!data) {
    if (error) {
      return <ErrorState title={t("page.loadError")} body={error.message} onRetry={() => refetch()} />;
    }
    return (
      <div style={s.skeletons}>
        <Skeleton height={28} width={320} />
        <Skeleton height={200} />
      </div>
    );
  }

  const refresh = (
    <RefreshControl
      phase={resync.phase}
      refreshed={refreshed}
      isStarting={resync.isStarting}
      isReady={resync.isReady}
      onRefresh={() => {
        setRefreshed(false);
        resync.start();
      }}
    />
  );

  const selected = data.documents.find((d) => d.path === chosenPath) ?? data.documents[0];

  if (!selected) {
    return (
      <div style={s.state}>
        <EmptyState
          icon="Folder"
          title={t("empty.title")}
          body={t("empty.body", { roots: data.search_roots.join(", ") })}
        />
        {refresh}
      </div>
    );
  }

  return (
    <div style={s.layout}>
      <aside style={s.aside}>
        <div style={s.heading}>
          <SectionLabel>{t("title")}</SectionLabel>
          <div className="mono" style={s.count}>
            {t("page.documentCount", { count: data.documents.length })}
          </div>
        </div>
        {refresh}
        <DocumentList documents={data.documents} selectedPath={selected.path} onSelect={setChosenPath} />
      </aside>
      <div style={s.main}>
        <DocumentPane repoId={repoId} path={selected.path} />
      </div>
    </div>
  );
}
