"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Icon, Modal, Toggle } from "@devdigest/ui";
import type { ConventionsSkillDraft, Skill } from "@devdigest/shared";
import { useConventionsSkillDraft } from "@/lib/hooks/conventions";
import { useCreateSkill, useUpdateSkill } from "@/lib/hooks/skills";
import { ApiError } from "@/lib/api";
import { useToast } from "@/lib/toast";
import { slugifySkillName } from "@/lib/skill-format";
import { SkillFormFields, type SkillDraft } from "@/app/skills/_components/SkillFormFields";
import { BODY_ROWS, MODAL_WIDTH, UPDATE_MESSAGE } from "./constants";
import { s } from "./styles";

function toForm(draft: ConventionsSkillDraft): SkillDraft {
  return { name: draft.name, description: draft.description, type: draft.type, body: draft.body };
}

export function CreateConventionsSkillModal({
  repoId,
  repoName,
  onClose,
  onSaved,
}: {
  repoId: string;
  repoName: string;
  onClose: () => void;
  onSaved?: (skill: Skill) => void;
}) {
  const t = useTranslations("conventions");
  const toast = useToast();
  const draftQuery = useConventionsSkillDraft(repoId, true);
  const create = useCreateSkill();
  const update = useUpdateSkill();
  const [form, setForm] = React.useState<SkillDraft | null>(null);
  const [enabled, setEnabled] = React.useState(true);
  const [nameError, setNameError] = React.useState<string | null>(null);

  const draft = draftQuery.data;
  React.useEffect(() => {
    if (draft && !form) setForm(toForm(draft));
  }, [draft, form]);

  const existingId = draft?.existing_skill_id ?? null;
  const saving = create.isPending || update.isPending;
  const name = form ? slugifySkillName(form.name) : "";
  const canSubmit = !!form && name.length > 0 && form.body.trim().length > 0 && !saving;
  const dirty =
    !!form && !!draft && (form.name !== draft.name || form.description !== draft.description || form.body !== draft.body);

  const handleError = (err: unknown) => {
    if (err instanceof ApiError && err.status === 409) setNameError(t("skillModal.nameTaken"));
    else toast.error(err instanceof Error ? err.message : t("skillModal.loadError"));
  };
  const handleSaved = (skill: Skill) => {
    toast.success(t("skillModal.created", { name: skill.name }));
    onSaved?.(skill);
    onClose();
  };

  const submit = () => {
    if (!form) return;
    setNameError(null);
    const content = { name, description: form.description.trim(), type: form.type, body: form.body };
    if (existingId) {
      update.mutate(
        { id: existingId, patch: { ...content, enabled, message: UPDATE_MESSAGE } },
        { onSuccess: handleSaved, onError: handleError },
      );
    } else {
      create.mutate(
        { ...content, enabled, source: "extracted" },
        { onSuccess: handleSaved, onError: handleError },
      );
    }
  };

  const footerNote = existingId
    ? t("skillModal.savesAsVersion", { version: (draft?.existing_skill_version ?? 0) + 1 })
    : t("skillModal.savesAsNew");

  return (
    <Modal
      width={MODAL_WIDTH}
      title={existingId ? t("skillModal.updateTitle") : t("skillModal.title")}
      subtitle={form?.name || draft?.name}
      onClose={onClose}
      footer={
        <div style={s.footer}>
          <span style={s.footerNote}>{form ? footerNote : null}</span>
          <Button kind="ghost" onClick={onClose}>
            {t("skillModal.cancel")}
          </Button>
          <Button kind="primary" icon="Sparkles" onClick={submit} disabled={!canSubmit} loading={saving}>
            {saving
              ? t("skillModal.saving")
              : existingId
                ? t("skillModal.submitUpdate")
                : t("skillModal.submit")}
          </Button>
        </div>
      }
    >
      {draftQuery.isError ? (
        <div style={s.error} role="alert">
          {draftQuery.error instanceof Error ? draftQuery.error.message : t("skillModal.loadError")}
        </div>
      ) : !form || !draft ? (
        <div style={s.status}>{t("skillModal.loading")}</div>
      ) : (
        <div style={s.body}>
          <div style={s.banner}>
            <Icon.Info size={15} style={s.bannerIcon} />
            <span>{t("skillModal.banner", { count: draft.accepted_count, repo: repoName })}</span>
          </div>
          <SkillFormFields
            value={form}
            onChange={(patch) => setForm((f) => (f ? { ...f, ...patch } : f))}
            dirty={dirty}
            bodyRows={BODY_ROWS}
            nameError={nameError}
          />
          <div style={s.enabledRow}>
            <span style={s.enabledLabel}>{t("skillModal.enabled")}</span>
            <Toggle on={enabled} onChange={setEnabled} />
            <span style={s.enabledHint}>{t("skillModal.enabledHint")}</span>
          </div>
        </div>
      )}
    </Modal>
  );
}
