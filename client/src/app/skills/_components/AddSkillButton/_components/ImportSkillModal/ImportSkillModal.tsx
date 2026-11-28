"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Icon, Markdown, Modal } from "@devdigest/ui";
import type { Skill, SkillImportPreview } from "@devdigest/shared";
import { useCreateSkill, useImportSkillPreview } from "@/lib/hooks/skills";
import { ApiError } from "@/lib/api";
import { useToast } from "@/lib/toast";
import { renderSkillBlock, slugifySkillName } from "@/lib/skill-format";
import { SkillFormFields, type SkillDraft } from "../../../SkillFormFields";
import { ACCEPT, MODAL_WIDTH } from "./constants";
import { hasDraggedFiles, readFileAsBase64 } from "./helpers";
import { s } from "./styles";

export function ImportSkillModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (skill: Skill) => void;
}) {
  const t = useTranslations("skills");
  const toast = useToast();
  const previewMut = useImportSkillPreview();
  const create = useCreateSkill();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [preview, setPreview] = React.useState<SkillImportPreview | null>(null);
  const [draft, setDraft] = React.useState<SkillDraft | null>(null);
  const [readError, setReadError] = React.useState<string | null>(null);
  const [nameError, setNameError] = React.useState<string | null>(null);
  const [dragging, setDragging] = React.useState(false);

  React.useEffect(() => {
    const block = (e: DragEvent) => {
      if (hasDraggedFiles(e.dataTransfer)) e.preventDefault();
    };
    window.addEventListener("dragover", block);
    window.addEventListener("drop", block);
    return () => {
      window.removeEventListener("dragover", block);
      window.removeEventListener("drop", block);
    };
  }, []);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setReadError(null);
    setNameError(null);
    try {
      const content_base64 = await readFileAsBase64(file);
      const result = await previewMut.mutateAsync({ filename: file.name, content_base64 });
      setPreview(result);
      setDraft({ name: result.name, description: result.description, type: result.type, body: result.body });
      if (result.name_taken) setNameError(t("import.nameTaken"));
    } catch (err) {
      setReadError(err instanceof ApiError ? err.message : t("import.failed"));
    }
  };

  const reset = () => {
    setPreview(null);
    setDraft(null);
    setNameError(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  const confirm = () => {
    if (!draft) return;
    const name = slugifySkillName(draft.name);
    create.mutate(
      { ...draft, name, description: draft.description.trim(), source: "imported", enabled: true },
      {
        onSuccess: (skill) => {
          toast.success(t("import.saved", { name: skill.name }));
          onCreated(skill);
        },
        onError: (err) => {
          if (err instanceof ApiError && err.status === 409) setNameError(t("import.nameTaken"));
        },
      },
    );
  };

  const canConfirm = !!draft && slugifySkillName(draft.name).length > 0 && !create.isPending;

  return (
    <Modal
      width={MODAL_WIDTH}
      title={t("import.title")}
      subtitle={t("import.subtitle")}
      onClose={onClose}
      footer={
        <div style={s.footer}>
          {preview && (
            <Button kind="ghost" icon="Upload" onClick={reset}>
              {t("import.back")}
            </Button>
          )}
          <span style={s.spacer} />
          <Button kind="ghost" onClick={onClose}>
            {t("import.cancel")}
          </Button>
          {preview && (
            <Button kind="primary" icon="Check" onClick={confirm} disabled={!canConfirm}>
              {create.isPending ? t("import.saving") : t("import.confirm")}
            </Button>
          )}
        </div>
      }
    >
      <div style={s.body}>
        <div style={s.trust} role="note">
          <Icon.AlertTriangle size={16} style={s.trustIcon} />
          <div>
            <div style={s.trustTitle}>{t("import.trustTitle")}</div>
            <div style={s.trustBody}>{t("import.trustBody")}</div>
          </div>
        </div>

        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          aria-label={t("import.choose")}
          style={s.hiddenInput}
          onChange={(e) => onFile(e.target.files?.[0])}
        />

        {!preview && (
          <div
            data-testid="import-dropzone"
            style={s.picker(dragging)}
            onDragEnter={(e) => {
              if (!hasDraggedFiles(e.dataTransfer)) return;
              e.preventDefault();
              setDragging(true);
            }}
            onDragOver={(e) => {
              if (!hasDraggedFiles(e.dataTransfer)) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              if (!previewMut.isPending) void onFile(e.dataTransfer.files?.[0]);
            }}
          >
            <Icon.Upload size={22} style={s.pickerIcon} />
            <Button kind="primary" icon="Upload" onClick={() => inputRef.current?.click()} disabled={previewMut.isPending}>
              {previewMut.isPending ? t("import.reading") : t("import.choose")}
            </Button>
            <span style={s.pickerHint}>{dragging ? t("import.dropActive") : t("import.dropHint")}</span>
            {readError && <span style={s.error}>{readError}</span>}
          </div>
        )}

        {preview && draft && (
          <>
            <div className="mono" style={s.sourceFile}>
              {t("import.sourceFile", { file: preview.source_file })}
            </div>
            {preview.warnings.length > 0 && (
              <div style={s.section}>
                <div style={s.sectionTitle}>{t("import.warnings")}</div>
                <ul style={s.list}>
                  {preview.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
            {preview.ignored_files.length > 0 && (
              <details style={s.section}>
                <summary style={s.sectionTitle}>
                  {t("import.ignoredTitle", { count: preview.ignored_files.length })}
                </summary>
                <ul className="mono" style={s.list}>
                  {preview.ignored_files.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </details>
            )}
            <SkillFormFields
              value={draft}
              onChange={(patch) => {
                setNameError(null);
                setDraft((d) => (d ? { ...d, ...patch } : d));
              }}
              showBody={false}
              nameError={nameError}
            />
            <div style={s.sectionTitle}>{t("import.preview")}</div>
            <div style={s.rendered}>
              <Markdown>{renderSkillBlock(draft)}</Markdown>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
