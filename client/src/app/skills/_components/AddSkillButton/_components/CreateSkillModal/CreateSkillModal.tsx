"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Modal } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { useCreateSkill } from "@/lib/hooks/skills";
import { ApiError } from "@/lib/api";
import { useToast } from "@/lib/toast";
import { slugifySkillName } from "@/lib/skill-format";
import { SkillFormFields, type SkillDraft } from "../../../SkillFormFields";
import { EMPTY_DRAFT, MODAL_WIDTH } from "./constants";
import { s } from "./styles";

export function CreateSkillModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (skill: Skill) => void;
}) {
  const t = useTranslations("skills");
  const toast = useToast();
  const create = useCreateSkill();
  const [draft, setDraft] = React.useState<SkillDraft>(EMPTY_DRAFT);
  const [nameError, setNameError] = React.useState<string | null>(null);

  const name = slugifySkillName(draft.name);
  const canSubmit = name.length > 0 && draft.body.trim().length > 0 && !create.isPending;

  const submit = () => {
    setNameError(null);
    create.mutate(
      { ...draft, name, description: draft.description.trim(), source: "manual" },
      {
        onSuccess: (skill) => {
          toast.success(t("create.created", { name: skill.name }));
          onCreated(skill);
        },
        onError: (err) => {
          if (err instanceof ApiError && err.status === 409) setNameError(t("create.nameTaken"));
        },
      },
    );
  };

  return (
    <Modal
      width={MODAL_WIDTH}
      title={t("create.title")}
      subtitle={t("create.subtitle")}
      onClose={onClose}
      footer={
        <div style={s.footer}>
          <Button kind="ghost" onClick={onClose}>
            {t("create.cancel")}
          </Button>
          <Button kind="primary" icon="Plus" onClick={submit} disabled={!canSubmit}>
            {create.isPending ? t("create.creating") : t("create.submit")}
          </Button>
        </div>
      }
    >
      <div style={s.body}>
        <SkillFormFields
          value={draft}
          onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))}
          bodyRows={10}
          nameError={nameError}
        />
      </div>
    </Modal>
  );
}
