import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import messages from "../../../../../../../messages/en/skills.json";
import { renderWithProviders } from "@/test/render";

const previewAsync = vi.fn();
const createMutate = vi.fn();
vi.mock("@/lib/hooks/skills", () => ({
  useImportSkillPreview: () => ({ mutateAsync: previewAsync, isPending: false }),
  useCreateSkill: () => ({ mutate: createMutate, isPending: false }),
}));

import { ImportSkillModal } from "./ImportSkillModal";

afterEach(() => {
  cleanup();
  previewAsync.mockReset();
  createMutate.mockReset();
});

const PREVIEW = {
  name: "flaky-test-gate",
  description: "Flag tests that depend on timing.",
  type: "rubric",
  body: "# Flaky tests\n\nCheck sleeps.",
  source_file: "flaky-test-gate/SKILL.md",
  ignored_files: ["flaky-test-gate/scripts/check.sh"],
  warnings: ["1 executable file(s) were ignored and will never run: flaky-test-gate/scripts/check.sh"],
  name_taken: false,
};

async function upload() {
  const file = new File(["zip-bytes"], "flaky.zip", { type: "application/zip" });
  fireEvent.change(screen.getByLabelText("Choose file"), { target: { files: [file] } });
  await screen.findByText("Skill file: flaky-test-gate/SKILL.md");
}

describe("ImportSkillModal", () => {
  it("shows the trust warning before anything is uploaded", () => {
    renderWithProviders(<ImportSkillModal onClose={() => {}} onCreated={() => {}} />, { skills: messages });
    expect(screen.getByText("You are importing someone else's instructions")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Confirm and save/ })).not.toBeInTheDocument();
  });

  it("previews the parsed skill, lists ignored files and saves only on confirm", async () => {
    previewAsync.mockResolvedValue(PREVIEW);
    const onCreated = vi.fn();
    createMutate.mockImplementation((_i, opts) => opts.onSuccess({ id: "s9", name: "flaky-test-gate" }));
    renderWithProviders(<ImportSkillModal onClose={() => {}} onCreated={onCreated} />, { skills: messages });
    await upload();
    expect(previewAsync.mock.calls[0]![0]).toMatchObject({ filename: "flaky.zip" });
    expect(screen.getByText("Ignored files (1)")).toBeInTheDocument();
    expect(screen.getByText(/will never run/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Skill: flaky-test-gate" })).toBeInTheDocument();
    expect(createMutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Confirm and save/ }));
    expect(createMutate.mock.calls[0]![0]).toMatchObject({ name: "flaky-test-gate", source: "imported" });
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
  });

  it("flags a name that is already taken", async () => {
    previewAsync.mockResolvedValue({ ...PREVIEW, name_taken: true });
    renderWithProviders(<ImportSkillModal onClose={() => {}} onCreated={() => {}} />, { skills: messages });
    await upload();
    expect(screen.getByText(/already exists — rename it/)).toBeInTheDocument();
  });

  it("previews a file dropped on the drop zone", async () => {
    previewAsync.mockResolvedValue(PREVIEW);
    renderWithProviders(<ImportSkillModal onClose={() => {}} onCreated={() => {}} />, { skills: messages });
    const zone = screen.getByTestId("import-dropzone");
    const file = new File(["# Body"], "skill.md", { type: "text/markdown" });
    const dataTransfer = { types: ["Files"], files: [file], dropEffect: "none" };
    fireEvent.dragEnter(zone, { dataTransfer });
    expect(screen.getByText("Drop the file to preview it")).toBeInTheDocument();
    fireEvent.drop(zone, { dataTransfer });
    await screen.findByText("Skill file: flaky-test-gate/SKILL.md");
    expect(previewAsync.mock.calls[0]![0]).toMatchObject({ filename: "skill.md" });
  });

  it("stops the browser from opening a file dropped outside the drop zone", () => {
    renderWithProviders(<ImportSkillModal onClose={() => {}} onCreated={() => {}} />, { skills: messages });
    const event = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: { types: ["Files"] } });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});
