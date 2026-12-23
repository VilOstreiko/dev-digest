"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel } from "@devdigest/ui";
import type { PrFile } from "@devdigest/shared";
import type { DiffTarget } from "@/components/diff-viewer";
import { usePrBrief } from "@/lib/hooks/brief";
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
  onOpenFile: (target: DiffTarget) => void;
}

export function OverviewTab({
  prBody,
  prId,
  repoId,
  repoFullName,
  files,
  onOpenFile,
}: OverviewTabProps) {
  const t = useTranslations("brief");
  const { data } = usePrBrief(prId);
  const brief = data?.brief ?? null;
  const generating = data?.generating ?? false;
  const showLists = generating || brief !== null;

  const openFile = (target: DiffTarget) => {
    if (files.some((f) => f.path === target.path)) onOpenFile(target);
    else notify.info(t("fileNotInDiff"));
  };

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
