import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { screen, cleanup, fireEvent } from "@testing-library/react";
import type { ConventionCandidate, ConventionsList } from "@devdigest/shared";
import messages from "../../../../../../../messages/en/conventions.json";
import skillsMessages from "../../../../../../../messages/en/skills.json";
import { renderWithProviders } from "@/test/render";

const push = vi.fn();
const extractMutate = vi.fn();
const updateMutate = vi.fn();
const statusMutate = vi.fn();
let listState: { data?: ConventionsList; isLoading: boolean; isError: boolean; error?: unknown };
let extractPending = false;

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("../CreateConventionsSkillModal", () => ({
  CreateConventionsSkillModal: ({ onSaved }: { onSaved: (skill: { id: string }) => void }) => (
    <button type="button" onClick={() => onSaved({ id: "skill-1" })}>
      fake save
    </button>
  ),
}));
vi.mock("@/lib/hooks/conventions", () => ({
  useConventions: () => ({ ...listState, refetch: vi.fn() }),
  useExtractConventions: () => ({ mutate: extractMutate, isPending: extractPending }),
  useUpdateConvention: () => ({ mutate: updateMutate, mutateAsync: vi.fn() }),
  useSetConventionsStatus: () => ({ mutate: statusMutate, isPending: false }),
  useDeleteConventionEvidence: () => ({ mutate: vi.fn() }),
  useConventionsSkillDraft: () => ({ data: undefined, isError: false }),
}));
vi.mock("@/lib/hooks/skills", () => ({
  useCreateSkill: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateSkill: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { ConventionsView } from "./ConventionsView";

const mk = (id: string, status: ConventionCandidate["status"], rule = `Rule ${id}`): ConventionCandidate => ({
  id,
  repo_id: "r1",
  rule,
  status,
  confidence: 0.8,
  evidence: [{ id: `${id}-e`, path: "src/a.ts", start_line: 1, end_line: 2, snippet: "const a = await b();", commit_sha: "abc" }],
  created_at: "2026-11-28T00:00:00.000Z",
  updated_at: "2026-11-28T00:00:00.000Z",
});

const render = () =>
  renderWithProviders(<ConventionsView repoId="r1" />, { conventions: messages, skills: skillsMessages });

beforeEach(() => {
  extractPending = false;
  listState = { isLoading: false, isError: false };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ConventionsView", () => {
  it("shows the empty state before the first scan and runs an extraction", () => {
    listState.data = { repo_full_name: "acme/payments-api", candidates: [], last_scan: null };
    render();
    expect(screen.getByText("No conventions extracted yet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Run extraction" }));
    expect(extractMutate).toHaveBeenCalledTimes(1);
  });

  it("shows a clear error when the extraction fails", () => {
    listState.data = { repo_full_name: "acme/payments-api", candidates: [], last_scan: null };
    extractMutate.mockImplementation((_v, opts) => opts.onError(new Error("OPENROUTER_API_KEY is not configured")));
    render();
    fireEvent.click(screen.getByRole("button", { name: "Run extraction" }));
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Extraction failed");
    expect(alert).toHaveTextContent("OPENROUTER_API_KEY is not configured");
  });

  it("shows a load error with retry", () => {
    listState = { isLoading: false, isError: true, error: new Error("boom") };
    render();
    expect(screen.getByText("Could not load conventions.")).toBeInTheDocument();
  });

  it("lists candidates with the accepted count and deselects all accepted", () => {
    listState.data = {
      repo_full_name: "acme/payments-api",
      candidates: [mk("a", "accepted"), mk("b", "accepted"), mk("c", "rejected"), mk("d", "pending")],
      last_scan: { created_at: new Date().toISOString(), commit_sha: "abc", sample_files: 12, model: "m" },
    };
    render();
    expect(screen.getByText("payments-api")).toBeInTheDocument();
    expect(screen.getByText(/Detected from 12 sample files/)).toBeInTheDocument();
    expect(screen.getByText("2 of 4 accepted")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Deselect all" }));
    expect(statusMutate).toHaveBeenCalledWith({ ids: ["a", "b"], status: "pending" });
  });

  it("changes one candidate's status and disables Create skill with nothing accepted", () => {
    listState.data = {
      repo_full_name: "acme/payments-api",
      candidates: [mk("d", "pending")],
      last_scan: { created_at: new Date().toISOString(), commit_sha: "abc", sample_files: 3, model: "m" },
    };
    render();
    expect(screen.getByRole("button", { name: "Create skill" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(updateMutate).toHaveBeenCalledWith({ id: "d", patch: { status: "accepted" } }, expect.anything());
  });

  it("re-scans from the header", () => {
    listState.data = {
      repo_full_name: "acme/payments-api",
      candidates: [mk("a", "accepted")],
      last_scan: { created_at: new Date().toISOString(), commit_sha: "abc", sample_files: 3, model: "m" },
    };
    render();
    fireEvent.click(screen.getByRole("button", { name: "Re-scan" }));
    expect(extractMutate).toHaveBeenCalledTimes(1);
  });

  it("opens the new skill's setup page after the skill is saved", () => {
    listState.data = {
      repo_full_name: "acme/payments-api",
      candidates: [mk("a", "accepted")],
      last_scan: { created_at: new Date().toISOString(), commit_sha: "abc", sample_files: 3, model: "m" },
    };
    render();
    fireEvent.click(screen.getByRole("button", { name: "Create skill" }));
    fireEvent.click(screen.getByRole("button", { name: "fake save" }));
    expect(push).toHaveBeenCalledWith("/skills/skill-1?tab=config");
  });
});
