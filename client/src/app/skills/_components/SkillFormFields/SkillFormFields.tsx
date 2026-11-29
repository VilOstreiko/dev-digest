"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { FormField, Icon, SelectInput, TextInput } from "@devdigest/ui";
import type { SkillType } from "@devdigest/shared";
import { SKILL_TYPES, approxTokens } from "@/lib/skill-format";
import { s } from "./styles";

export interface SkillDraft {
  name: string;
  description: string;
  type: SkillType;
  body: string;
}

export function SkillFormFields({
  value,
  onChange,
  dirty,
  showBody = true,
  bodyRows = 18,
  nameError,
}: {
  value: SkillDraft;
  onChange: (patch: Partial<SkillDraft>) => void;
  dirty?: boolean;
  showBody?: boolean;
  bodyRows?: number;
  nameError?: string | null;
}) {
  const t = useTranslations("skills");
  const typeOptions = SKILL_TYPES.map((v) => ({ value: v, label: t(`type.${v}`) }));
  return (
    <>
      <FormField label={t("form.name")} required hint={nameError ?? t("form.nameHint")}>
        <TextInput
          value={value.name}
          onChange={(name) => onChange({ name })}
          placeholder={t("form.namePlaceholder")}
          aria-label={t("form.name")}
          mono
        />
      </FormField>
      <FormField label={t("form.description")} hint={t("form.descriptionHint")}>
        <TextInput
          value={value.description}
          onChange={(description) => onChange({ description })}
          placeholder={t("form.descriptionPlaceholder")}
          aria-label={t("form.description")}
        />
      </FormField>
      <FormField label={t("form.type")}>
        <SelectInput
          value={value.type}
          onChange={(v) => onChange({ type: v as SkillType })}
          options={typeOptions}
        />
      </FormField>
      {showBody && (
        <FormField label={t("form.body")} required>
          <div style={s.editor}>
            <div style={s.editorHeader}>
              <Icon.FileText size={14} style={s.fileIcon} />
              <span className="mono" style={s.fileName}>
                {(value.name || "skill") + ".md"}
              </span>
              {dirty && <span style={s.unsaved}>{t("form.unsaved")}</span>}
              <span className="mono tnum" style={s.tokens}>
                {t("form.tokens", { count: approxTokens(value.body) })}
              </span>
            </div>
            <textarea
              className="mono"
              aria-label={t("form.body")}
              value={value.body}
              rows={bodyRows}
              placeholder={t("form.bodyPlaceholder")}
              onChange={(e) => onChange({ body: e.target.value })}
              style={s.textarea}
              spellCheck={false}
            />
          </div>
        </FormField>
      )}
    </>
  );
}
