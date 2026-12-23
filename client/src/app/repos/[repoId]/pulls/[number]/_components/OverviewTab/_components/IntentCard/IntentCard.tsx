"use client";

import React from "react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { Badge, Button, Icon, SectionLabel, Skeleton } from "@devdigest/ui";
import type { PrIntentRecord } from "@devdigest/shared";
import { useDeriveIntent, usePrIntent } from "@/lib/hooks/intent";
import { RELATIVE_TIME_TICK_MS } from "./constants";
import {
  confidenceColor,
  confidenceKey,
  isMissingContext,
  reasonKey,
  sourceLabel,
  statusKey,
  unavailableSources,
} from "./helpers";
import { s } from "./styles";

function IntentShell({ footer, children }: { footer?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section style={s.card}>
      {children}
      {footer ? <div style={s.footerSlot}>{footer}</div> : null}
    </section>
  );
}

export function IntentCard({ prId, footer }: { prId: string | null; footer?: React.ReactNode }) {
  const t = useTranslations("prReview");
  const format = useFormatter();
  const now = useNow({ updateInterval: RELATIVE_TIME_TICK_MS });
  const id = prId ?? "";
  const { data, isLoading, isError, refetch } = usePrIntent(id);
  const derive = useDeriveIntent(id);

  if (!prId) return null;

  const title = <SectionLabel icon="Target">{t("intent.title")}</SectionLabel>;

  if (isLoading) {
    return (
      <IntentShell footer={footer}>
        {title}
        <Skeleton height={120} />
      </IntentShell>
    );
  }

  if (isError) {
    return (
      <IntentShell footer={footer}>
        {title}
        <div style={s.stateBody}>
          <span style={s.stateText}>{t("intent.error")}</span>
          <Button kind="secondary" size="sm" icon="RefreshCw" onClick={() => refetch()}>
            {t("intent.retry")}
          </Button>
        </div>
      </IntentShell>
    );
  }

  const intent: PrIntentRecord | null = data?.intent ?? null;

  if (!intent) {
    return (
      <IntentShell footer={footer}>
        {title}
        <div style={s.stateBody}>
          <div>
            <div style={s.stateText}>{t("intent.empty")}</div>
            <div style={s.stateHint}>{t("intent.emptyHint")}</div>
          </div>
          <Button
            kind="primary"
            size="sm"
            icon="Sparkles"
            loading={derive.isPending}
            disabled={derive.isPending}
            onClick={() => derive.mutate()}
          >
            {derive.isPending ? t("intent.deriving") : t("intent.derive")}
          </Button>
        </div>
      </IntentShell>
    );
  }

  const missing = unavailableSources(intent.sources);

  return (
    <IntentShell footer={footer}>
      <SectionLabel
        icon="Target"
        right={
          <div style={s.headerRight}>
            <Badge color={confidenceColor(intent.confidence)}>
              {t(confidenceKey(intent.confidence))}
            </Badge>
            {intent.stale && (
              <Badge color="var(--warn)">{t("intent.stale")}</Badge>
            )}
            <Button
              kind="secondary"
              size="sm"
              icon="RefreshCw"
              loading={derive.isPending}
              disabled={derive.isPending}
              onClick={() => derive.mutate()}
            >
              {derive.isPending ? t("intent.deriving") : t("intent.rederive")}
            </Button>
          </div>
        }
      >
        {t("intent.title")}
      </SectionLabel>
      <div>
        <blockquote style={s.summary}>{intent.summary}</blockquote>

        <div style={s.columns}>
          <div>
            <div style={s.colLabel("var(--ok)")}>
              <Icon.Check size={14} aria-hidden />
              {t("intent.inScope")}
            </div>
            {intent.in_scope.length > 0 ? (
              <ul style={s.list("var(--text-secondary)")}>
                {intent.in_scope.map((item, i) => (
                  <li key={`in-${i}-${item}`} style={s.listItem}>
                    <span aria-hidden style={s.bullet} />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <div style={s.emptyList}>{t("intent.noneListed")}</div>
            )}
          </div>
          <div>
            <div style={s.colLabel("var(--text-muted)")}>
              <Icon.X size={14} aria-hidden />
              {t("intent.outOfScope")}
            </div>
            {intent.out_of_scope.length > 0 ? (
              <ul style={s.list("var(--text-muted)")}>
                {intent.out_of_scope.map((item, i) => (
                  <li key={`out-${i}-${item}`} style={s.listItem}>
                    <span aria-hidden style={s.bullet} />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <div style={s.emptyList}>{t("intent.noneListed")}</div>
            )}
          </div>
        </div>

        {isMissingContext(intent) && <div style={s.hint}>{t("intent.lowHint")}</div>}

        {intent.sources.length > 0 && (
          <div style={s.sources}>
            <div style={s.colLabel("var(--text-muted)")}>{t("intent.sources")}</div>
            <ul style={s.sourceList}>
              {intent.sources.map((src) => (
                <li key={`${src.kind}-${src.ref}`} style={s.sourceRow}>
                  <Badge>{src.kind}</Badge>
                  <span className="mono">{sourceLabel(src)}</span>
                  <span style={s.sourceStatus(src.status === "unavailable")}>
                    {t(statusKey(src.status))}
                    {src.reason ? ` · ${t(reasonKey(src.reason))}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {missing.length > 0 && (
          <div style={s.hint}>{t("intent.missingContext", { count: missing.length })}</div>
        )}

        <div style={s.footer}>
          <span>{format.relativeTime(new Date(intent.derived_at), now)}</span>
          {intent.model && <span className="mono">{intent.model}</span>}
        </div>
      </div>
    </IntentShell>
  );
}
