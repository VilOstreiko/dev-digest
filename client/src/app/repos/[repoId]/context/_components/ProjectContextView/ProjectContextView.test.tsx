import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../messages/en/context.json";
import { ToastProvider } from "@/lib/toast";
import { renderWithProviders } from "@/test/render";
import { ProjectContextView } from "./ProjectContextView";

const doc = (path: string, type: string, tokens: number, used_by_agents: number) => ({
  path,
  type,
  size: tokens * 4,
  tokens,
  used_by_agents,
});

const API_DOC = doc("docs/specs/api.md", "specs", 1200, 2);
const OUTAGE_DOC = doc("insights/outage.md", "insights", 340, 1);
const NEW_DOC = doc("docs/new-guide.md", "docs", 50, 0);

const BODIES: Record<string, string> = {
  "docs/specs/api.md": "# API rules",
  "insights/outage.md": "# Outage lesson",
  "docs/new-guide.md": "# New guide",
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function stubServer(initial: { documents?: unknown[]; roots?: string[]; cloned?: boolean } = {}) {
  const server = {
    documents: initial.documents ?? [API_DOC, OUTAGE_DOC],
    roots: initial.roots ?? ["specs", "docs", "insights"],
    cloned: initial.cloned ?? true,
    updatedAt: "2026-12-22T10:00:00.000Z",
    resyncs: 0,
    resyncFails: false,
    lists: 0,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input);
      if (url.pathname === "/repos/r1/resync" && init?.method === "POST") {
        server.resyncs += 1;
        if (server.resyncFails) return json({ error: { code: "internal", message: "boom" } }, 500);
        return json({ status: "queued" }, 202);
      }
      if (url.pathname === "/repos/r1/index-state") {
        return json({ status: "full", updatedAt: server.updatedAt });
      }
      if (!server.cloned) {
        return json(
          { error: { code: "conflict", message: "not cloned", details: { reason: "not_cloned" } } },
          409,
        );
      }
      if (url.pathname === "/repos/r1/context") {
        server.lists += 1;
        return json({ search_roots: server.roots, documents: server.documents });
      }
      const path = url.searchParams.get("path")!;
      const found = [API_DOC, OUTAGE_DOC, NEW_DOC].find((d) => d.path === path)!;
      return json({ ...found, content: BODIES[path] });
    }),
  );
  return server;
}

const renderView = () => renderWithProviders(<ProjectContextView repoId="r1" />, { context: messages });

function renderLeavable() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30_000 }, mutations: { retry: false } },
  });
  const tree = (open: boolean) => (
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ context: messages }}>
        <ToastProvider>{open ? <ProjectContextView repoId="r1" /> : null}</ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
  const view = render(tree(true));
  return { leave: () => view.rerender(tree(false)), comeBack: () => view.rerender(tree(true)) };
}

const rows = () => within(screen.getByRole("list", { name: "Documents" })).getAllByRole("button");

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

async function refreshButton() {
  const button = await screen.findByRole("button", { name: "Refresh documents" });
  await vi.waitFor(() => expect(button).toBeEnabled());
  return button;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("ProjectContextView", () => {
  it("lists path and type under the count and shows the selected document with tokens and agents", async () => {
    stubServer();
    renderView();

    const count = await screen.findByText("2 documents");
    const list = screen.getByRole("list", { name: "Documents" });
    expect(count.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(rows()).toHaveLength(2);
    expect(within(rows()[0]!).getByTitle("docs/specs/api.md")).toBeInTheDocument();
    expect(within(rows()[0]!).getByText("specs")).toBeInTheDocument();
    expect(within(rows()[1]!).getByTitle("insights/outage.md")).toBeInTheDocument();
    expect(within(rows()[1]!).getByText("insights")).toBeInTheDocument();

    fireEvent.click(rows()[1]!);

    const pane = screen.getByRole("article");
    expect(await within(pane).findByRole("heading", { name: "Outage lesson" })).toBeInTheDocument();
    expect(within(pane).getByText("340 tokens")).toBeInTheDocument();
    expect(within(pane).getByText("Used by 1 agent")).toBeInTheDocument();
    expect(rows()[1]).toHaveAttribute("aria-current", "true");
    expect(rows()[0]).not.toHaveAttribute("aria-current");
  });

  it("asks the server to resync and shows the new list once the refresh finishes", async () => {
    const server = stubServer();
    renderView();
    await screen.findByText("2 documents");
    const button = await refreshButton();
    vi.useFakeTimers();

    fireEvent.click(button);
    await advance(2_000);
    expect(server.resyncs).toBe(1);
    expect(screen.getByText("Refreshing…")).toBeInTheDocument();
    expect(rows()).toHaveLength(2);

    server.documents = [NEW_DOC, API_DOC, OUTAGE_DOC];
    server.updatedAt = "2026-12-22T10:00:05.000Z";
    const listsBefore = server.lists;
    await advance(2_000);

    expect(screen.getByText("3 documents")).toBeInTheDocument();
    expect(within(rows()[0]!).getByTitle("docs/new-guide.md")).toBeInTheDocument();
    expect(screen.getByText("Documents refreshed.")).toBeInTheDocument();
    expect(screen.queryByText("Refreshing…")).not.toBeInTheDocument();
    await advance(5_000);
    expect(server.lists - listsBefore).toBe(1);
  });

  it("says after 120 seconds that the refresh did not complete and keeps the previous list", async () => {
    const server = stubServer();
    renderView();
    await screen.findByText("2 documents");
    const button = await refreshButton();
    vi.useFakeTimers();
    const failed = "The refresh did not complete. The list shows the previous state.";

    fireEvent.click(button);
    await advance(10);
    server.documents = [NEW_DOC];
    await advance(119_000);
    expect(screen.getByText("Refreshing…")).toBeInTheDocument();
    expect(screen.queryByText(failed)).not.toBeInTheDocument();

    await advance(1_500);

    expect(screen.getByText(failed)).toBeInTheDocument();
    expect(screen.getByText("2 documents")).toBeInTheDocument();
    expect(within(rows()[0]!).getByTitle("docs/specs/api.md")).toBeInTheDocument();
    expect(within(rows()[1]!).getByTitle("insights/outage.md")).toBeInTheDocument();
  });

  it("says at once that the refresh did not complete when the resync request fails", async () => {
    const server = stubServer();
    server.resyncFails = true;
    renderView();
    await screen.findByText("2 documents");
    const button = await refreshButton();
    vi.useFakeTimers();
    const failed = "The refresh did not complete. The list shows the previous state.";
    expect(screen.queryByText(failed)).not.toBeInTheDocument();

    server.documents = [NEW_DOC];
    fireEvent.click(button);
    await advance(10);

    expect(server.resyncs).toBe(1);
    expect(screen.getByText(failed)).toBeInTheDocument();
    expect(screen.queryByText("Refreshing…")).not.toBeInTheDocument();
    expect(screen.getByText("2 documents")).toBeInTheDocument();
    expect(within(rows()[0]!).getByTitle("docs/specs/api.md")).toBeInTheDocument();
    expect(within(rows()[1]!).getByTitle("insights/outage.md")).toBeInTheDocument();
  });

  it("shows a refresh still running to a returning user and then the new list", async () => {
    const server = stubServer();
    const page = renderLeavable();
    await screen.findByText("2 documents");
    const button = await refreshButton();
    vi.useFakeTimers();

    fireEvent.click(button);
    await advance(10);
    page.leave();
    expect(screen.queryByRole("button", { name: "Refresh documents" })).not.toBeInTheDocument();
    await advance(2_000);
    page.comeBack();
    await advance(10);

    expect(screen.getByText("Refreshing…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh documents" })).toBeDisabled();
    expect(screen.getByText("2 documents")).toBeInTheDocument();

    server.documents = [NEW_DOC, API_DOC, OUTAGE_DOC];
    server.updatedAt = "2026-12-22T10:00:05.000Z";
    await advance(2_000);

    expect(screen.getByText("3 documents")).toBeInTheDocument();
    expect(screen.queryByText("Refreshing…")).not.toBeInTheDocument();
    expect(server.resyncs).toBe(1);
  });

  it.each([
    { after: "10 s", away: 10_000 },
    { after: "121 s", away: 121_000 },
  ])("shows the new list to a user who returns $after after leaving a refresh that then finished", async ({ away }) => {
    const server = stubServer();
    const page = renderLeavable();
    await screen.findByText("2 documents");
    const button = await refreshButton();
    vi.useFakeTimers();

    fireEvent.click(button);
    await advance(10);
    page.leave();
    server.documents = [NEW_DOC, API_DOC, OUTAGE_DOC];
    server.updatedAt = "2026-12-22T10:00:05.000Z";
    await advance(away);
    page.comeBack();
    await advance(10);

    expect(screen.getByText("3 documents")).toBeInTheDocument();
    expect(within(rows()[0]!).getByTitle("docs/new-guide.md")).toBeInTheDocument();
    expect(
      screen.queryByText("The refresh did not complete. The list shows the previous state."),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Refreshing…")).not.toBeInTheDocument();
  });

  it("names the configured root folders when there are no documents", async () => {
    stubServer({ documents: [], roots: ["rfcs", "adr"] });
    renderView();

    expect(await screen.findByText("No spec files yet")).toBeInTheDocument();
    expect(screen.getByText("Put Markdown files inside a folder named rfcs, adr, then refresh.")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Documents" })).not.toBeInTheDocument();
  });

  it("asks to sync a repository that is not cloned and lists documents after checking again", async () => {
    const server = stubServer({ cloned: false });
    renderView();

    expect(await screen.findByText("Sync the repository first")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Refresh documents" })).not.toBeInTheDocument();

    server.cloned = true;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));

    expect(await screen.findByText("2 documents")).toBeInTheDocument();
    expect(screen.queryByText("Sync the repository first")).not.toBeInTheDocument();
  });
});
