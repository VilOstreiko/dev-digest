"use client";

import React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Badge, Button, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { useDeleteSkill, useSkill, useSkills, useUpdateSkill } from "@/lib/hooks/skills";
import { ApiError } from "@/lib/api";
import { useToast } from "@/lib/toast";
import { skillTint, skillTypeColor } from "@/lib/skill-format";
import { AddSkillButton } from "../../../_components/AddSkillButton";
import { SkillCard } from "../../../_components/SkillCard";
import { filterSkills } from "../../../_components/SkillsListView/helpers";
import { SkillEditor, isSkillTab, type SkillTabKey } from "../SkillEditor";
import { s } from "./styles";

export function SkillDetailView({ id }: { id: string }) {
  const t = useTranslations("skills");
  const router = useRouter();
  const search = useSearchParams();
  const toast = useToast();
  const { data: skills } = useSkills();
  const { data: skill, isLoading, isError, error, refetch } = useSkill(id);
  const update = useUpdateSkill();
  const del = useDeleteSkill();
  const [query, setQuery] = React.useState("");

  const raw = search.get("tab");
  const tab: SkillTabKey = isSkillTab(raw) ? raw : "config";
  const setTab = (next: SkillTabKey) => {
    const sp = new URLSearchParams(search.toString());
    sp.set("tab", next);
    router.replace(`/skills/${id}?${sp.toString()}`);
  };

  const crumb = [
    { label: t("page.crumbLab") },
    { label: t("page.crumbSkills"), href: "/skills" },
    { label: skill?.name ?? t("detail.crumbSkill") },
  ];

  const onDelete = () => {
    if (!skill) return;
    if (!window.confirm(t("detail.deleteConfirm", { name: skill.name }))) return;
    del.mutate(skill.id, {
      onSuccess: () => {
        toast.success(t("detail.deleted", { name: skill.name }));
        router.push("/skills");
      },
    });
  };

  const notFound = !isLoading && (error instanceof ApiError ? error.status === 404 : !skill && !isError);

  return (
    <AppShell crumb={crumb}>
      <div style={s.layout}>
        <aside style={s.aside}>
          <div style={s.asideHeader}>
            <h1 style={s.asideTitle}>{t("page.heading")}</h1>
            <AddSkillButton compact />
          </div>
          <div style={s.search}>
            <Icon.Search size={13} style={s.searchIcon} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("page.searchPlaceholder")}
              aria-label={t("page.searchPlaceholder")}
              style={s.searchInput}
            />
          </div>
          <div style={s.asideList}>
            {filterSkills(skills ?? [], query).map((sk) => (
              <SkillCard
                key={sk.id}
                skill={sk}
                active={sk.id === id}
                onClick={() => router.push(`/skills/${sk.id}?tab=${tab}`)}
                onToggle={(enabled) => update.mutate({ id: sk.id, patch: { enabled } })}
                onDeleted={sk.id === id ? () => router.push("/skills") : undefined}
              />
            ))}
          </div>
        </aside>

        {notFound ? (
          <div style={s.main}>
            <ErrorState title={t("detail.notFound.title")} body={t("detail.notFound.body")} />
          </div>
        ) : isError ? (
          <div style={s.main}>
            <ErrorState body={t("detail.loadError")} onRetry={() => refetch()} />
          </div>
        ) : isLoading || !skill ? (
          <div style={s.loading}>
            <Skeleton height={24} width={240} />
            <Skeleton height={200} />
          </div>
        ) : (
          <div style={s.main}>
            <div style={s.header}>
              <div style={s.headerIcon(skillTypeColor(skill.type))}>
                <Icon.Sparkles size={16} />
              </div>
              <h1 className="mono" style={s.title}>
                {skill.name}
              </h1>
              <Badge color={skillTypeColor(skill.type)} bg={skillTint(skillTypeColor(skill.type))}>
                {t(`type.${skill.type}`)}
              </Badge>
              <Badge mono icon="GitCommit">{`v${skill.version}`}</Badge>
              <div style={s.headerActions}>
                <Button kind="secondary" size="sm" icon="Trash" onClick={onDelete} disabled={del.isPending}>
                  {t("detail.delete")}
                </Button>
              </div>
            </div>
            <div style={s.editor}>
              <SkillEditor skill={skill} tab={tab} onTab={setTab} />
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
