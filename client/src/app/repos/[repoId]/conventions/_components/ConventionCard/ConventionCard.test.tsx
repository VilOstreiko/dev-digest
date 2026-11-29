import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import type { ConventionCandidate } from "@devdigest/shared";
import messages from "../../../../../../../messages/en/conventions.json";
import { renderWithProviders } from "@/test/render";
import { ConventionCard } from "./ConventionCard";

afterEach(cleanup);

const candidate = (over: Partial<ConventionCandidate> = {}): ConventionCandidate => ({
  id: "c1",
  repo_id: "r1",
  rule: "Always use async/await instead of .then() chains",
  status: "pending",
  confidence: 0.91,
  evidence: [
    { id: "e1", path: "src/api/users.ts", start_line: 23, end_line: 31, snippet: "const user = await db.users.find(id);", commit_sha: "abc123" },
    { id: "e2", path: "src/api/posts.ts", start_line: 4, end_line: 5, snippet: "const posts = await db.posts.findMany();", commit_sha: "abc123" },
  ],
  created_at: "2026-11-28T00:00:00.000Z",
  updated_at: "2026-11-28T00:00:00.000Z",
  ...over,
});

function setup(over: Partial<ConventionCandidate> = {}, onSaveRule = vi.fn().mockResolvedValue(undefined)) {
  const onStatus = vi.fn();
  const onRemoveEvidence = vi.fn();
  renderWithProviders(
    <ConventionCard
      candidate={candidate(over)}
      repoFullName="acme/payments-api"
      onStatus={onStatus}
      onSaveRule={onSaveRule}
      onRemoveEvidence={onRemoveEvidence}
    />,
    { conventions: messages },
  );
  return { onStatus, onRemoveEvidence, onSaveRule };
}

describe("ConventionCard", () => {
  it("shows the rule, the first evidence linked to GitHub, and the confidence", () => {
    setup();
    expect(screen.getByText("Always use async/await instead of .then() chains")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "src/api/users.ts:23-31" });
    expect(link).toHaveAttribute("href", "https://github.com/acme/payments-api/blob/abc123/src/api/users.ts#L23-L31");
    expect(link).toHaveAttribute("target", "_blank");
    expect(screen.getByText("const user = await db.users.find(id);")).toBeInTheDocument();
    expect(screen.queryByText("src/api/posts.ts:4-5")).not.toBeInTheDocument();
    expect(screen.getByText("91%")).toBeInTheDocument();
  });

  it("reveals the remaining evidence with Show more", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Show 1 more" }));
    expect(screen.getByRole("link", { name: "src/api/posts.ts:4-5" })).toBeInTheDocument();
  });

  it("accepts, unaccepts and rejects", () => {
    const { onStatus } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(onStatus).toHaveBeenLastCalledWith("accepted");
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(onStatus).toHaveBeenLastCalledWith("rejected");
    cleanup();
    const accepted = setup({ status: "accepted" });
    fireEvent.click(screen.getByRole("button", { name: "Accepted" }));
    expect(accepted.onStatus).toHaveBeenLastCalledWith("pending");
  });

  it("offers Undo on a rejected card", () => {
    const { onStatus } = setup({ status: "rejected" });
    expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(onStatus).toHaveBeenCalledWith("pending");
  });

  it("edits the rule inline and shows a save error", async () => {
    const onSaveRule = vi.fn().mockRejectedValueOnce(new Error("Another convention already has this rule."));
    setup({}, onSaveRule);
    fireEvent.click(screen.getByRole("button", { name: "Edit rule" }));
    const input = screen.getByRole("textbox", { name: "Convention rule" });
    fireEvent.change(input, { target: { value: "Prefer async/await" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByText("Another convention already has this rule.")).toBeInTheDocument());
    expect(onSaveRule).toHaveBeenCalledWith("Prefer async/await");
  });

  it("removes a single evidence only when more than one remains", () => {
    const { onRemoveEvidence } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Remove this evidence" }));
    expect(onRemoveEvidence).toHaveBeenCalledWith("e1");
    cleanup();
    setup({ evidence: [candidate().evidence[0]!] });
    expect(screen.queryByRole("button", { name: "Remove this evidence" })).not.toBeInTheDocument();
  });
});
