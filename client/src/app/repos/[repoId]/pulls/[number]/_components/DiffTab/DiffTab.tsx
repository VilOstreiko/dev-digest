"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Skeleton } from "@devdigest/ui";
import {
  DiffViewer,
  type DiffCommentApi,
  type DiffFindingApi,
  type DiffTarget,
} from "@/components/diff-viewer";
import {
  usePrComments,
  useCreatePrComment,
  usePrReviews,
  useFindingAction,
} from "@/lib/hooks/reviews";
import { useSmartDiff } from "@/lib/hooks/smart-diff";
import { notify } from "@/lib/toast";
import type { FindingRecord, PrFile } from "@devdigest/shared";
import { FindingCard } from "../FindingCard";
import { DiffToolbar, type DiffOrder } from "./_components/DiffToolbar";
import { RoleGroup } from "./_components/RoleGroup";
import {
  buildRoleGroups,
  diffTotals,
  flaggedPathsOf,
  hasReviewRun,
  latestReviewFindings,
} from "./helpers";

interface DiffTabProps {
  prId: string | null;
  filesCount: number;
  files: PrFile[];
  canComment?: boolean;
  order: DiffOrder;
  onOrderChange: (order: DiffOrder) => void;
  target?: DiffTarget | null;
  onTargetShown?: () => void;
}

export function DiffTab({
  prId,
  filesCount,
  files,
  canComment,
  order,
  onOrderChange,
  target,
  onTargetShown,
}: DiffTabProps) {
  const { data: comments } = usePrComments(prId);
  const { data: reviews } = usePrReviews(prId);
  const smartDiff = useSmartDiff(prId);
  const create = useCreatePrComment(prId);
  const action = useFindingAction();
  const t = useTranslations("prReview");
  const [showOverride, setShowOverride] = React.useState<boolean | null>(null);

  const inlineFindings = React.useMemo(() => latestReviewFindings(reviews), [reviews]);
  const flaggedPaths = React.useMemo(() => flaggedPathsOf(smartDiff.data), [smartDiff.data]);
  const groups = React.useMemo(() => buildRoleGroups(smartDiff.data, files), [smartDiff.data, files]);
  const totals = React.useMemo(() => diffTotals(files), [files]);

  const toggleCount = (comments?.length ?? 0) + inlineFindings.length;
  const show = showOverride ?? inlineFindings.length > 0;

  const commenting: DiffCommentApi = {
    comments: comments ?? [],
    canComment: !!canComment && !!prId,
    showComments: show,
    posting: create.isPending,
    onSubmit: async (input) => {
      try {
        const res = await create.mutateAsync(input);
        setShowOverride(true);
        return res;
      } catch (err) {
        notify.error(err instanceof Error ? err.message : "Couldn't post the comment to GitHub.");
        throw err;
      }
    },
  };

  const findingApi: DiffFindingApi = {
    findings: inlineFindings,
    flaggedPaths,
    show,
    renderFinding: (f: FindingRecord) => (
      <FindingCard
        f={f}
        variant="inline"
        pending={action.isPending && action.variables?.findingId === f.id}
        onAction={(a) => action.mutate({ findingId: f.id, action: a, prId: prId ?? undefined })}
      />
    ),
  };

  const flat = order === "original" || smartDiff.isError;
  const shownTarget = React.useMemo(() => (target ? { ...target } : null), [target, groups]);
  const layoutSettled = order === "original" || smartDiff.fetchStatus === "idle";

  React.useEffect(() => {
    if (shownTarget && layoutSettled) onTargetShown?.();
  }, [shownTarget, layoutSettled, onTargetShown]);

  return (
    <section aria-label={t("smartDiff.filesChanged")}>
      <DiffToolbar
        filesCount={filesCount}
        additions={totals.additions}
        deletions={totals.deletions}
        order={order}
        onOrderChange={onOrderChange}
        reviewRun={hasReviewRun(reviews)}
        groupingFailed={order === "smart" && smartDiff.isError}
        toggleCount={toggleCount}
        showComments={show}
        onToggleComments={() => setShowOverride(!show)}
      />
      {flat ? (
        <DiffViewer
          files={files}
          commenting={commenting}
          findings={findingApi}
          target={shownTarget}
        />
      ) : smartDiff.isLoading ? (
        <Skeleton height={120} />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          {groups.map((g) => (
            <RoleGroup
              key={g.role}
              role={g.role}
              files={g.files}
              flaggedCount={g.flaggedCount}
              commenting={commenting}
              findings={findingApi}
              target={shownTarget}
            />
          ))}
        </div>
      )}
    </section>
  );
}
