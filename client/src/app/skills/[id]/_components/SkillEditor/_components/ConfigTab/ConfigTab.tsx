"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, FormField, TextInput, Toggle } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { useUpdateSkill } from "@/lib/hooks/skills";
import { ApiError } from "@/lib/api";
import { useToast } from "@/lib/toast";
import { SkillFormFields, type SkillDraft } from "../../../../../_components/SkillFormFields";
import { changedFields, draftFrom } from "./helpers";
import { s } from "./styles";

export function ConfigTab({ skill }: { skill: Skill }) {
  const t = useTranslations("skills");
  const toast = useToast();
  const update = useUpdateSkill();
  const [draft, setDraft] = React.useState<SkillDraft>(() => draftFrom(skill));
  const [message, setMessage] = React.useState("");
  const [nameError, setNameError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setDraft(draftFrom(skill));
    setMessage("");
    setNameError(null);
  }, [skill.id, skill.version]);

  const patch = changedFields(skill, draft);
  const dirty = Object.keys(patch).length > 0;
  const valid = draft.name.trim().length > 0 && draft.body.trim().length > 0;

  const save = () => {
    setNameError(null);
    update.mutate(
      { id: skill.id, patch: { ...patch, ...(message.trim() ? { message: message.trim() } : {}) } },
      {
        onSuccess: (data) => toast.success(t("config.saved", { version: data.version })),
        onError: (err) => {
          if (err instanceof ApiError && err.status === 409) setNameError(t("create.nameTaken"));
        },
      },
    );
  };

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t("config.title")}</h2>
        <Badge mono icon="GitCommit">{`v${skill.version}`}</Badge>
        <label style={s.enabledLabel}>
          {t("form.enabled")}
          <Toggle
            on={skill.enabled}
            onChange={(enabled) => update.mutate({ id: skill.id, patch: { enabled } })}
            size={16}
          />
        </label>
      </div>
      <SkillFormFields
        value={draft}
        onChange={(p) => setDraft((d) => ({ ...d, ...p }))}
        dirty={dirty}
        nameError={nameError}
      />
      {dirty && (
        <FormField label={t("config.message")}>
          <TextInput
            value={message}
            onChange={setMessage}
            placeholder={t("config.messagePlaceholder")}
            aria-label={t("config.message")}
          />
        </FormField>
      )}
      <div style={s.actions}>
        <Button kind="primary" icon="Check" onClick={save} disabled={!dirty || !valid || update.isPending}>
          {update.isPending ? t("config.saving") : t("config.save")}
        </Button>
        {dirty && (
          <Button kind="ghost" onClick={() => setDraft(draftFrom(skill))}>
            {t("config.reset")}
          </Button>
        )}
      </div>
    </div>
  );
}
