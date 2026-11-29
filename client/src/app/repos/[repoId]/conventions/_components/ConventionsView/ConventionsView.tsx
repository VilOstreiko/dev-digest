"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import type { ConventionStatus } from "@devdigest/shared";
import {
  useConventions,
  useDeleteConventionEvidence,
  useExtractConventions,
  useSetConventionsStatus,
  useUpdateConvention,
} from "@/lib/hooks/conventions";
import { ApiError } from "@/lib/api";
import { useToast } from "@/lib/toast";
import { ConventionCard } from "../ConventionCard";
import { CreateConventionsSkillModal } from "../CreateConventionsSkillModal";
import { RELATIVE_TIME_TICK_MS, SKELETON_CARDS } from "./constants";
import { repoShortName } from "./helpers";
import { s } from "./styles";

export function ConventionsView({ repoId }: { repoId: string }) {
  const t = useTranslations("conventions");
  const format = useFormatter();
  const now = useNow({ updateInterval: RELATIVE_TIME_TICK_MS });
  const toast = useToast();
  const router = useRouter();
  const { data, isLoading, isError, error, refetch } = useConventions(repoId);
  const extract = useExtractConventions(repoId);
  const updateOne = useUpdateConvention(repoId);
  const setStatus = useSetConventionsStatus(repoId);
  const removeEvidence = useDeleteConventionEvidence(repoId);
  const [extractError, setExtractError] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [modalOpen, setModalOpen] = React.useState(false);

  const repoName = repoShortName(data?.repo_full_name) ?? t("page.repoFallback");
  const candidates = data?.candidates ?? [];
  const accepted = candidates.filter((c) => c.status === "accepted");

  const runExtraction = () => {
    setExtractError(null);
    extract.mutate(undefined, {
      onSuccess: (r) =>
        toast.success(
          t("page.extracted", {
            added: r.added,
            merged: r.merged_duplicates,
            dropped: r.dropped_unverified,
            skipped: r.skipped_existing,
          }),
        ),
      onError: (err) => setExtractError(err instanceof Error ? err.message : t("page.extractionFailed")),
    });
  };

  const changeStatus = (id: string, status: ConventionStatus) => {
    setBusyId(id);
    updateOne.mutate(
      { id, patch: { status } },
      {
        onError: (err) => toast.error(err instanceof Error ? err.message : t("card.updateFailed")),
        onSettled: () => setBusyId(null),
      },
    );
  };

  const saveRule = async (id: string, rule: string) => {
    try {
      await updateOne.mutateAsync({ id, patch: { rule } });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) throw new Error(t("card.ruleTaken"));
      throw err;
    }
  };

  const errorBanner = extractError && (
    <div style={s.banner} role="alert">
      <Icon.AlertTriangle size={15} style={s.bannerIcon} />
      <span style={s.bannerText}>
        <strong>{t("page.extractionFailed")}</strong> — {extractError}
      </span>
      <Button size="sm" kind="ghost" onClick={() => setExtractError(null)}>
        {t("page.dismiss")}
      </Button>
    </div>
  );

  if (isLoading) {
    return (
      <div style={s.page}>
        {Array.from({ length: SKELETON_CARDS }).map((_, i) => (
          <Skeleton key={i} height={160} />
        ))}
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div style={s.page}>
        <ErrorState
          title={t("page.loadError")}
          body={error instanceof Error ? error.message : undefined}
          onRetry={() => refetch()}
        />
      </div>
    );
  }

  if (!data.last_scan && candidates.length === 0) {
    return (
      <div style={s.page}>
        {errorBanner}
        <div style={s.centered}>
          <EmptyState
            icon="ListChecks"
            title={t("page.empty.title")}
            body={t("page.empty.body")}
            cta={extract.isPending ? t("page.scanning") : t("page.empty.cta")}
            onCta={runExtraction}
            ctaLoading={extract.isPending}
          />
        </div>
      </div>
    );
  }

  return (
    <div style={s.page}>
      <div style={s.header}>
        <div style={s.titleWrap}>
          <h1 style={s.title}>
            {t("page.headingPrefix")}
            <span className="mono" style={s.repo}>
              {repoName}
            </span>
          </h1>
          <p style={s.subtitle}>
            {data.last_scan
              ? t("page.scanSummary", {
                  count: data.last_scan.sample_files,
                  when: format.relativeTime(new Date(data.last_scan.created_at), now),
                })
              : t("page.subtitle")}
          </p>
        </div>
        <Button icon="RefreshCw" onClick={runExtraction} loading={extract.isPending}>
          {extract.isPending ? t("page.scanning") : t("page.rescan")}
        </Button>
      </div>

      {errorBanner}

      <div style={s.toolbar}>
        <Button
          icon="X"
          disabled={accepted.length === 0 || setStatus.isPending}
          onClick={() => setStatus.mutate({ ids: accepted.map((c) => c.id), status: "pending" })}
        >
          {t("page.deselectAll")}
        </Button>
        <span style={s.count}>
          {t("page.acceptedCount", { accepted: accepted.length, total: candidates.length })}
        </span>
        <span style={s.spacer} />
        <Button kind="primary" icon="Sparkles" disabled={accepted.length === 0} onClick={() => setModalOpen(true)}>
          {t("page.createSkill")}
        </Button>
      </div>

      {candidates.length === 0 ? (
        <p style={s.muted}>{t("page.noCandidates")}</p>
      ) : (
        <div style={s.list}>
          {candidates.map((c) => (
            <ConventionCard
              key={c.id}
              candidate={c}
              repoFullName={data.repo_full_name}
              busy={busyId === c.id}
              onStatus={(status) => changeStatus(c.id, status)}
              onSaveRule={(rule) => saveRule(c.id, rule)}
              onRemoveEvidence={(evidenceId) =>
                removeEvidence.mutate(
                  { id: c.id, evidenceId },
                  { onError: (err) => toast.error(err instanceof Error ? err.message : t("card.updateFailed")) },
                )
              }
            />
          ))}
        </div>
      )}

      {modalOpen && (
        <CreateConventionsSkillModal
          repoId={repoId}
          repoName={repoName}
          onClose={() => setModalOpen(false)}
          onSaved={(skill) => router.push(`/skills/${skill.id}?tab=config`)}
        />
      )}
    </div>
  );
}
