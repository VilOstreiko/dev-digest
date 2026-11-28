import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import messages from "../../../../../../../messages/en/skills.json";
import { renderWithProviders } from "@/test/render";
import { ApiError } from "@/lib/api";

const mutate = vi.fn();
vi.mock("@/lib/hooks/skills", () => ({
  useCreateSkill: () => ({ mutate, isPending: false }),
}));

import { CreateSkillModal } from "./CreateSkillModal";

afterEach(() => {
  cleanup();
  mutate.mockReset();
});

function fill() {
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Edge Cases" } });
  fireEvent.change(screen.getByLabelText("Skill body"), { target: { value: "# Check edges" } });
}

describe("CreateSkillModal", () => {
  it("disables submit until name and body are filled", () => {
    renderWithProviders(<CreateSkillModal onClose={() => {}} onCreated={() => {}} />, { skills: messages });
    expect(screen.getByRole("button", { name: /Create skill/ })).toBeDisabled();
    fill();
    expect(screen.getByRole("button", { name: /Create skill/ })).toBeEnabled();
  });

  it("submits a slugified manual skill and reports creation", async () => {
    const onCreated = vi.fn();
    mutate.mockImplementation((_input, opts) => opts.onSuccess({ id: "s1", name: "edge-cases" }));
    renderWithProviders(<CreateSkillModal onClose={() => {}} onCreated={onCreated} />, { skills: messages });
    fill();
    fireEvent.click(screen.getByRole("button", { name: /Create skill/ }));
    expect(mutate.mock.calls[0]![0]).toMatchObject({ name: "edge-cases", body: "# Check edges", source: "manual" });
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
  });

  it("shows an inline error on a duplicate name", async () => {
    mutate.mockImplementation((_input, opts) => opts.onError(new ApiError("dup", 409, "conflict")));
    renderWithProviders(<CreateSkillModal onClose={() => {}} onCreated={() => {}} />, { skills: messages });
    fill();
    fireEvent.click(screen.getByRole("button", { name: /Create skill/ }));
    expect(await screen.findByText("A skill with this name already exists.")).toBeInTheDocument();
  });
});
