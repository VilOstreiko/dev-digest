"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, IconBtn, SectionLabel, Skeleton } from "@devdigest/ui";
import type { PrBrief } from "@devdigest/shared";
import { useGenerateBrief, usePrBrief } from "@/lib/hooks/brief";
import { usePrReviews, usePrRuns } from "@/lib/hooks/reviews";
import { notify } from "@/lib/toast";
import { VerdictBanner, reviewCounts } from "../../../VerdictBanner";
import { newestReviewWithVerdict, runOfReview } from "./helpers";
import { s } from "./styles";

const REVIEW_POLL_MS = 15_000;

export function BriefSummary({ prId }: { prId: string | null }) {
  const t = useTranslations("brief");
  const { data, isLoading, refetch } = usePrBrief(prId);
  const generate = useGenerateBrief(prId);

  if (!prId) return null;

  const brief = data?.brief ?? null;
  const generating = data?.generating ?? false;
  const error = data?.error ?? null;
  const start = () => generate.mutate();
  const reload = async () => {
    const result = await refetch();
    if (result.error) notify.error(result.error.message);
  };

  return (
    <section aria-label={t("title")}>
      <SectionLabel
        icon="FileText"
        right={
          brief?.stale && !generating ? <Badge color="var(--warn)">{t("stale")}</Badge> : undefined
        }
      >
        {t("title")}
      </SectionLabel>
      {isLoading ? (
        <Skeleton height={110} />
      ) : !data ? (
        <div style={s.stateCard}>
          <span style={s.stateText}>{t("loadError")}</span>
          <Button kind="secondary" size="sm" icon="RefreshCw" onClick={reload}>
            {t("retry")}
          </Button>
        </div>
      ) : generating ? (
        <Skeleton height={110} />
      ) : (
        <div style={s.stack}>
          {error && (
            <div style={s.stateCard}>
              <span style={s.stateText}>
                {t(`failure.${error.code}`, { key: error.key ?? "" })}
              </span>
              <Button
                kind="secondary"
                size="sm"
                icon="RefreshCw"
                loading={generate.isPending}
                onClick={start}
              >
                {t("retry")}
              </Button>
            </div>
          )}
          {brief ? (
            <BriefContent prId={prId} brief={brief} onRefresh={start} />
          ) : (
            !error && (
              <div style={s.stateCard}>
                <span style={s.stateText}>{t("empty")}</span>
                <Button
                  kind="primary"
                  size="sm"
                  icon="Sparkles"
                  loading={generate.isPending}
                  onClick={start}
                >
                  {t("generate")}
                </Button>
              </div>
            )
          )}
        </div>
      )}
    </section>
  );
}

function BriefContent({
  prId,
  brief,
  onRefresh,
}: {
  prId: string;
  brief: PrBrief;
  onRefresh: () => void;
}) {
  const t = useTranslations("brief");
  const { data: reviews } = usePrReviews(prId, REVIEW_POLL_MS);
  const { data: runs } = usePrRuns(prId, REVIEW_POLL_MS);
  const review = newestReviewWithVerdict(reviews);
  const refresh = <IconBtn icon="RefreshCw" label={t("refresh")} onClick={onRefresh} />;

  return (
    <>
      {review ? (
        <VerdictBanner
          verdict={review.verdict}
          summary={brief.summary}
          score={review.score}
          {...reviewCounts(review.findings)}
          agentName={review.agent_name}
          run={runOfReview(runs, review)}
          action={refresh}
        />
      ) : (
        <div style={s.summaryCard}>
          <p style={s.summary}>{brief.summary}</p>
          {refresh}
        </div>
      )}
      {brief.missing.length > 0 && (
        <div style={s.missing}>
          <span style={s.missingTitle}>{t("missingTitle")}</span>
          <ul style={s.missingList}>
            {brief.missing.map((input) => (
              <li key={`${input.kind}-${input.path}-${input.reason}`}>
                {`${input.path ?? t(`inputKind.${input.kind}`)}: ${t(`inputReason.${input.reason}`)}`}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
