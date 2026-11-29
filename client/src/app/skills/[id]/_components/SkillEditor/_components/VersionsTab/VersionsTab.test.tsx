import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent } from "@testing-library/react";
import type { Skill, SkillVersion } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/skills.json";
import { renderWithProviders } from "@/test/render";

const restore = vi.fn();
const VERSIONS: SkillVersion[] = [
  { skill_id: "s1", version: 2, body: "line a\nline c", message: "Tightened", created_at: "2026-11-20T10:00:00.000Z" },
  { skill_id: "s1", version: 1, body: "line a\nline b", message: null, created_at: "2026-11-01T10:00:00.000Z" },
];
vi.mock("@/lib/hooks/skills", () => ({
  useSkillVersions: () => ({ data: VERSIONS, isLoading: false, isError: false, refetch: vi.fn() }),
  useRestoreSkillVersion: () => ({ mutate: restore, isPending: false }),
}));

import { VersionsTab } from "./VersionsTab";

afterEach(() => {
  cleanup();
  restore.mockReset();
});

const SKILL: Skill = {
  id: "s1",
  name: "x",
  description: "",
  type: "custom",
  source: "manual",
  body: "line a\nline c",
  enabled: true,
  version: 2,
};

describe("Skill VersionsTab", () => {
  it("lists versions with the current one marked", () => {
    renderWithProviders(<VersionsTab skill={SKILL} />, { skills: messages });
    expect(screen.getByText("2 versions")).toBeInTheDocument();
    expect(screen.getByText("Current")).toBeInTheDocument();
    expect(screen.getByText("Tightened")).toBeInTheDocument();
    expect(screen.getByText("No change note")).toBeInTheDocument();
  });

  it("shows a diff against the current body", () => {
    renderWithProviders(<VersionsTab skill={SKILL} />, { skills: messages });
    fireEvent.click(screen.getByRole("button", { name: /Diff/ }));
    expect(screen.getByText("v1 → v2 (current)")).toBeInTheDocument();
    const diff = screen.getByTestId("version-diff");
    expect(diff.textContent).toContain("-line b");
    expect(diff.textContent).toContain("+line c");
  });

  it("restores an older version", () => {
    renderWithProviders(<VersionsTab skill={SKILL} />, { skills: messages });
    fireEvent.click(screen.getByRole("button", { name: /Restore/ }));
    expect(restore.mock.calls[0]![0]).toEqual({ id: "s1", version: 1 });
  });
});
