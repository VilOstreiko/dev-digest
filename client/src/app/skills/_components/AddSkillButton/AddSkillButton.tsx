"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, Dropdown } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { CreateSkillModal } from "./_components/CreateSkillModal";
import { ImportSkillModal } from "./_components/ImportSkillModal";

export type AddSkillMode = "create" | "import";

export function AddSkillButton({
  compact,
  mode,
  onModeChange,
}: {
  compact?: boolean;
  mode?: AddSkillMode | null;
  onModeChange?: (mode: AddSkillMode | null) => void;
}) {
  const t = useTranslations("skills");
  const router = useRouter();
  const [ownMode, setOwnMode] = React.useState<AddSkillMode | null>(null);
  const current = mode !== undefined ? mode : ownMode;
  const setMode = onModeChange ?? setOwnMode;

  const onCreated = (skill: Skill) => {
    setMode(null);
    router.push(`/skills/${skill.id}?tab=config`);
  };

  return (
    <>
      {current === "create" && <CreateSkillModal onClose={() => setMode(null)} onCreated={onCreated} />}
      {current === "import" && <ImportSkillModal onClose={() => setMode(null)} onCreated={onCreated} />}
      <Dropdown
        width={240}
        align="right"
        trigger={
          <Button kind="primary" size="sm" icon="Plus" iconRight="ChevronDown">
            {compact ? t("page.add") : t("page.addSkill")}
          </Button>
        }
        items={[
          { label: t("page.menu.create"), icon: "Edit", onClick: () => setMode("create") },
          { label: t("page.menu.fromFile"), icon: "Upload", onClick: () => setMode("import") },
        ]}
      />
    </>
  );
}
