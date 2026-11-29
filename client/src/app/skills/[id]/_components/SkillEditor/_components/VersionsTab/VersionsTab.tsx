"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, ErrorState, Skeleton } from "@devdigest/ui";
import type { Skill, SkillVersion } from "@devdigest/shared";
import { useRestoreSkillVersion, useSkillVersions } from "@/lib/hooks/skills";
import { useToast } from "@/lib/toast";
import { VersionDiffModal } from "./_components/VersionDiffModal";
import { s } from "./styles";

export function VersionsTab({ skill }: { skill: Skill }) {
  const t = useTranslations("skills");
  const toast = useToast();
  const { data: versions, isLoading, isError, refetch } = useSkillVersions(skill.id);
  const restore = useRestoreSkillVersion();
  const [diffOf, setDiffOf] = React.useState<SkillVersion | null>(null);

  const onRestore = (v: SkillVersion) =>
    restore.mutate(
      { id: skill.id, version: v.version },
      { onSuccess: (data) => toast.success(t("versions.restored", { version: v.version, current: data.version })) },
    );

  return (
    <div style={s.wrap}>
      {diffOf && (
        <VersionDiffModal
          fromVersion={diffOf.version}
          toVersion={skill.version}
          before={diffOf.body}
          after={skill.body}
          onClose={() => setDiffOf(null)}
        />
      )}
      <div style={s.header}>
        <h2 style={s.h2}>{t("versions.title")}</h2>
        {versions && <Badge>{t("versions.count", { count: versions.length })}</Badge>}
      </div>
      <p style={s.subtitle}>{t("versions.subtitle")}</p>
      {isLoading && <Skeleton height={72} />}
      {isError && <ErrorState body={t("versions.loadError")} onRetry={() => refetch()} />}
      <div style={s.list}>
        {(versions ?? []).map((v) => {
          const current = v.version === skill.version;
          return (
            <div key={v.version} style={s.row(current)}>
              <span className="mono" style={s.versionChip(current)}>{`v${v.version}`}</span>
              <div style={s.meta}>
                <div style={s.message(!!v.message)}>{v.message || t("versions.noMessage")}</div>
                <div className="mono" style={s.date}>
                  {v.created_at.slice(0, 10)}
                </div>
              </div>
              {current ? (
                <Badge color="var(--ok)" bg="color-mix(in srgb, var(--ok) 14%, transparent)" dot>
                  {t("versions.current")}
                </Badge>
              ) : (
                <div style={s.actions}>
                  <Button kind="secondary" size="sm" icon="Eye" onClick={() => setDiffOf(v)}>
                    {t("versions.diff")}
                  </Button>
                  <Button
                    kind="secondary"
                    size="sm"
                    icon="History"
                    onClick={() => onRestore(v)}
                    disabled={restore.isPending}
                  >
                    {t("versions.restore")}
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
