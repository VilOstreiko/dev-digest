"use client";

import React, { useState } from "react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { Avatar, Badge, Button, Icon, Skeleton } from "@devdigest/ui";
import { usePrHistory } from "@/lib/hooks/blast";
import { githubPrUrl } from "@/lib/github-urls";
import { AVATAR_SIZE, RELATIVE_TIME_TICK_MS } from "./constants";
import { hintKey } from "./helpers";
import { s } from "./styles";

export function PriorPrsCard({
  prId,
  repoFullName,
}: {
  prId: string | null;
  repoFullName: string | null;
}) {
  const t = useTranslations("blast");
  const format = useFormatter();
  const now = useNow({ updateInterval: RELATIVE_TIME_TICK_MS });
  const [open, setOpen] = useState(false);
  const { data, isLoading, isError, refetch } = usePrHistory(prId ?? "");

  if (!prId) return null;

  const history = data?.history ?? [];
  const hint = data ? hintKey(data.reason) : null;

  return (
    <section style={s.card}>
      <button
        type="button"
        style={s.toggle}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon.History size={14} aria-hidden style={s.historyIcon} />
        <span>{t("history.title")}</span>
        {data && <Badge>{history.length}</Badge>}
        <Icon.ChevronDown size={14} aria-hidden style={open ? s.chevronOpen : s.chevron} />
      </button>
      {open && (
        <div style={s.body}>
          {isLoading && <Skeleton height={60} />}
          {isError && (
            <div style={s.stateBody}>
              <span style={s.stateText}>{t("error")}</span>
              <Button kind="secondary" size="sm" icon="RefreshCw" onClick={() => refetch()}>
                {t("retry")}
              </Button>
            </div>
          )}
          {data && hint && <div style={s.hint}>{t(hint)}</div>}
          {data && !hint && history.length === 0 && (
            <div style={s.hint}>{t("history.empty")}</div>
          )}
          {history.length > 0 && (
            <ul style={s.list}>
              {history.map((item) => (
                <li key={item.pr_number} style={s.row}>
                  <div style={s.titleLine}>
                    {repoFullName ? (
                      <a
                        href={githubPrUrl(repoFullName, item.pr_number)}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={s.link}
                      >
                        <span style={s.number}>#{item.pr_number}</span> {item.title}
                      </a>
                    ) : (
                      <span>
                        <span style={s.number}>#{item.pr_number}</span> {item.title}
                      </span>
                    )}
                  </div>
                  <div style={s.meta}>
                    <Avatar name={item.author} size={AVATAR_SIZE} />
                    <span>
                      {item.author} · {format.relativeTime(new Date(item.merged_at), now)}
                    </span>
                  </div>
                  {item.notes && <div style={s.notes}>{item.notes}</div>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
