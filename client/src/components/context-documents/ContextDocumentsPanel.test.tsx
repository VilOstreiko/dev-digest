import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import type { AttachedDocument, ContextDocument, InheritedDocument } from "@devdigest/shared";
import messages from "../../../messages/en/context.json";
import { renderWithProviders } from "@/test/render";
import { ContextDocumentsPanel } from "./ContextDocumentsPanel";

const doc = (path: string, tokens: number, size = tokens * 4): ContextDocument => ({
  path,
  type: path.split("/")[0]!,
  size,
  tokens,
  used_by_agents: 0,
});

const saved = (path: string, tokens: number, status: AttachedDocument["status"] = "ok"): AttachedDocument => ({
  path,
  type: path.split("/")[0]!,
  tokens,
  status,
});

const DOCUMENTS = [
  doc("specs/big.md", 30_000, 102_401),
  doc("docs/a.md", 100),
  doc("specs/c.md", 200),
  doc("insights/b.md", 40, 102_400),
];
const ATTACHED = [saved("specs/c.md", 200), saved("docs/a.md", 100)];

type SaveOptions = { onSettled: (data: unknown, error: unknown) => void };

function renderPanel({
  variant = "agent",
  documents = DOCUMENTS,
  attached = ATTACHED,
  inherited,
}: {
  variant?: "agent" | "skill";
  documents?: ContextDocument[];
  attached?: AttachedDocument[];
  inherited?: InheritedDocument[];
} = {}) {
  const onSave = vi.fn<(paths: string[], options: SaveOptions) => void>();
  renderWithProviders(
    <ContextDocumentsPanel
      repoId="r1"
      variant={variant}
      title="Project context"
      hint="Check a document to attach it."
      list={{
        data: { search_roots: ["specs", "docs", "insights"], documents },
        error: null,
        refetch: vi.fn(),
      }}
      attached={{ data: { documents: attached, inherited }, error: null, refetch: vi.fn() }}
      onSave={onSave}
    />,
    { context: messages },
  );
  const lastSaved = () => onSave.mock.lastCall?.[0];
  return { onSave, lastSaved };
}

const checkbox = (path: string) => screen.getByRole("checkbox", { name: `Attach ${path}` });
const handle = (path: string) =>
  screen.getByRole("button", { name: `Move ${path} with the up and down arrow keys` });
const listedPaths = () =>
  screen.getAllByRole("checkbox").map((c) => c.getAttribute("aria-label")!.replace("Attach ", ""));
const rowOf = (path: string) => checkbox(path).closest("li")!;
const WARNING = "Large context: more than 20,000 tokens are attached. Consider attaching fewer documents.";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ContextDocumentsPanel", () => {
  it("lists attached documents first and saves the whole list on every check, uncheck and move", () => {
    const { onSave, lastSaved } = renderPanel();

    expect(listedPaths()).toEqual(["specs/c.md", "docs/a.md", "insights/b.md", "specs/big.md"]);
    expect(within(rowOf("docs/a.md")).getByText("docs")).toBeInTheDocument();
    expect(checkbox("specs/c.md")).toBeChecked();
    expect(checkbox("insights/b.md")).not.toBeChecked();
    expect(
      screen.getByText("Attached documents are added as untrusted data to every review run that uses this agent or skill."),
    ).toBeInTheDocument();

    fireEvent.click(checkbox("insights/b.md"));
    expect(lastSaved()).toEqual(["specs/c.md", "docs/a.md", "insights/b.md"]);

    fireEvent.click(checkbox("specs/c.md"));
    expect(lastSaved()).toEqual(["docs/a.md", "insights/b.md"]);

    handle("docs/a.md").focus();
    fireEvent.keyDown(handle("docs/a.md"), { key: "ArrowDown" });
    expect(lastSaved()).toEqual(["insights/b.md", "docs/a.md"]);
    expect(listedPaths().slice(0, 2)).toEqual(["insights/b.md", "docs/a.md"]);
    expect(handle("docs/a.md")).toHaveFocus();

    fireEvent.keyDown(handle("docs/a.md"), { key: "ArrowUp" });
    expect(lastSaved()).toEqual(["docs/a.md", "insights/b.md"]);

    fireEvent.dragStart(rowOf("insights/b.md"));
    fireEvent.dragOver(rowOf("docs/a.md"));
    fireEvent.drop(rowOf("docs/a.md"));
    expect(lastSaved()).toEqual(["insights/b.md", "docs/a.md"]);
    expect(onSave).toHaveBeenCalledTimes(5);
  });

  it("states how attached documents are used for a skill with no documents to list", () => {
    renderPanel({ variant: "skill", documents: [], attached: [] });

    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(
      screen.getByText("Attached documents are added as untrusted data to every review run that uses this agent or skill."),
    ).toBeInTheDocument();
  });

  it("filters rows by path ignoring letter case", () => {
    renderPanel();

    fireEvent.change(screen.getByRole("textbox", { name: "Filter documents…" }), {
      target: { value: "SPECS/" },
    });

    expect(listedPaths()).toEqual(["specs/c.md", "specs/big.md"]);
  });

  it("disables an unattached document above 100 KB and gives the limit as the reason", () => {
    renderPanel();

    expect(checkbox("specs/big.md")).toBeDisabled();
    expect(checkbox("specs/big.md")).toHaveAccessibleDescription("Larger than the 100 KB limit");
    expect(within(rowOf("specs/big.md")).getByText("Larger than the 100 KB limit")).toBeInTheDocument();
    expect(checkbox("insights/b.md")).toBeEnabled();
  });

  it("opens a preview with the rendered text, token count and attached state", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string) => {
        const path = new URL(input).searchParams.get("path")!;
        const found = DOCUMENTS.find((d) => d.path === path)!;
        return new Response(JSON.stringify({ ...found, content: `# Body of ${path}` }), { status: 200 });
      }),
    );
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Preview insights/b.md" }));
    const unattached = screen.getByRole("dialog");
    expect(await within(unattached).findByRole("heading", { name: "Body of insights/b.md" })).toBeInTheDocument();
    expect(within(unattached).getByText("40 tokens")).toBeInTheDocument();
    expect(within(unattached).getByText("Not attached")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Preview docs/a.md" }));
    const attached = screen.getByRole("dialog");
    expect(await within(attached).findByRole("heading", { name: "Body of docs/a.md" })).toBeInTheDocument();
    expect(within(attached).getByText("100 tokens")).toBeInTheDocument();
    expect(within(attached).getByText("Attached")).toBeInTheDocument();
  });

  it("shows an inherited document as a read-only row naming the skill and counts each document once", () => {
    renderPanel({
      inherited: [
        { ...saved("insights/b.md", 40), skills: [{ id: "s1", name: "Security" }] },
        { ...saved("docs/a.md", 100), skills: [{ id: "s1", name: "Security" }] },
      ],
    });

    const row = screen.getByRole("listitem", { name: "insights/b.md, inherited from Security" });
    expect(within(row).getByText("Inherited from Security")).toBeInTheDocument();
    expect(within(row).queryByRole("checkbox")).not.toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: /^Move / })).not.toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: /^Remove / })).not.toBeInTheDocument();
    expect(
      screen.queryByRole("listitem", { name: "docs/a.md, inherited from Security" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("≈ 340 tokens")).toBeInTheDocument();
  });

  it("totals only the usable documents attached to a skill", () => {
    renderPanel({
      variant: "skill",
      attached: [
        ...ATTACHED,
        saved("docs/gone.md", 700, "missing"),
        saved("specs/big.md", 30_000, "too_large"),
      ],
    });

    expect(screen.getByText("≈ 300 tokens")).toBeInTheDocument();
    expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
  });

  it("warns once the total passes 20,000 tokens and keeps every action available", () => {
    const { lastSaved } = renderPanel({
      documents: [doc("docs/large.md", 20_000), doc("docs/one.md", 1)],
      attached: [saved("docs/large.md", 20_000)],
    });
    expect(screen.getByText("≈ 20,000 tokens")).toBeInTheDocument();
    expect(screen.queryByText(WARNING)).not.toBeInTheDocument();

    fireEvent.click(checkbox("docs/one.md"));

    expect(screen.getByText("≈ 20,001 tokens")).toBeInTheDocument();
    expect(screen.getByText(WARNING)).toBeInTheDocument();
    expect(checkbox("docs/one.md")).toBeEnabled();
    fireEvent.click(checkbox("docs/large.md"));
    expect(lastSaved()).toEqual(["docs/one.md"]);
  });

  it("marks missing and too large attachments and offers to remove them", () => {
    const { lastSaved } = renderPanel({
      attached: [saved("docs/gone.md", 0, "missing"), saved("specs/big.md", 30_000, "too_large")],
    });

    expect(within(rowOf("docs/gone.md")).getByText("missing")).toBeInTheDocument();
    expect(within(rowOf("specs/big.md")).getByText("too large")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Preview docs/gone.md" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Remove docs/gone.md" }));
    expect(lastSaved()).toEqual(["specs/big.md"]);

    fireEvent.click(screen.getByRole("button", { name: "Remove specs/big.md" }));
    expect(lastSaved()).toEqual([]);
  });

  it("shows an error and returns to the last saved state when a save fails", () => {
    const { onSave } = renderPanel();

    fireEvent.click(checkbox("insights/b.md"));
    expect(checkbox("insights/b.md")).toBeChecked();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    act(() => onSave.mock.lastCall![1].onSettled(undefined, new Error("boom")));

    expect(screen.getByRole("alert")).toHaveTextContent("Couldn’t save the change.");
    expect(checkbox("insights/b.md")).not.toBeChecked();
    expect(listedPaths()).toEqual(["specs/c.md", "docs/a.md", "insights/b.md", "specs/big.md"]);
  });
});
