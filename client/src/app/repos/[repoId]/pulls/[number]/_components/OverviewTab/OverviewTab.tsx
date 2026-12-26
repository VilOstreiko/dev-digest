"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel } from "@devdigest/ui";
import type { PrFile } from "@devdigest/shared";
import type { DiffTarget } from "@/components/diff-viewer";
import { usePrBrief, useRefreshAfterGeneration } from "@/lib/hooks/brief";
import { notify } from "@/lib/toast";
import { IntentCard } from "./_components/IntentCard";
import { BlastRadiusCard } from "./_components/BlastRadiusCard";
import { BriefSummary } from "./_components/BriefSummary";
import { RiskAreas } from "./_components/RiskAreas";
import { ReviewFocus } from "./_components/ReviewFocus";
import { s } from "./styles";

interface OverviewTabProps {
  prBody: string | null | undefined;
  prId: string | null;
  repoId: string;
  repoFullName: string | null;
  files: PrFile[];
  filesRefreshing?: boolean;
  onOpenFile: (target: DiffTarget) => void;
}

export function OverviewTab({
  prBody,
  prId,
  repoId,
  repoFullName,
  files,
  filesRefreshing = false,
  onOpenFile,
}: OverviewTabProps) {
  const t = useTranslations("brief");
  const { data } = usePrBrief(prId);
  useRefreshAfterGeneration(prId, data);
  const brief = data?.brief ?? null;
  const generating = data?.generating ?? false;
  const showLists = generating || brief !== null;
  const [waitingTarget, setWaitingTarget] = React.useState<DiffTarget | null>(null);

  const isInDiff = (target: DiffTarget) => files.some((f) => f.path === target.path);
  const openOrReport = (target: DiffTarget) => {
    if (isInDiff(target)) onOpenFile(target);
    else notify.info(t("fileNotInDiff"));
  };
  const openFile = (target: DiffTarget) => {
    const mustWait = filesRefreshing && !isInDiff(target);
    setWaitingTarget(mustWait ? target : null);
    if (!mustWait) openOrReport(target);
  };

  React.useEffect(() => {
    if (!waitingTarget || filesRefreshing) return;
    setWaitingTarget(null);
    openOrReport(waitingTarget);
  }, [waitingTarget, filesRefreshing]);

  return (
    <>
      <BriefSummary prId={prId} />
      <div style={s.topGrid}>
        <IntentCard
          prId={prId}
          footer={
            showLists ? (
              <RiskAreas risks={brief?.risks ?? []} generating={generating} onOpenFile={openFile} />
            ) : undefined
          }
        />
        <BlastRadiusCard prId={prId} repoId={repoId} repoFullName={repoFullName} />
      </div>
      {showLists && (
        <ReviewFocus
          items={brief?.review_focus ?? []}
          generating={generating}
          onOpenFile={openFile}
        />
      )}
      {prBody && (
        <section style={s.descriptionBox}>
          <SectionLabel icon="MessageSquare">Description</SectionLabel>
          <div style={s.descriptionText}>{prBody}</div>
        </section>
      )}
    </>
  );
}
