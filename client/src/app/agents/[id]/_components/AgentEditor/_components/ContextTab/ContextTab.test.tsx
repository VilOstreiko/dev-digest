import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { Agent } from "@devdigest/shared";
import agents from "../../../../../../../../messages/en/agents.json";
import context from "../../../../../../../../messages/en/context.json";
import { ContextTab } from "./ContextTab";

const active = vi.hoisted(() => ({ repo: { id: "r1" } as { id: string } | null }));

vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ activeRepo: active.repo }),
}));

const AGENT = { id: "ag1" } as Agent;

const doc = (path: string, tokens: number) => ({
  path,
  type: "docs",
  size: tokens * 4,
  tokens,
  used_by_agents: 0,
});

const attached = (path: string, tokens: number) => ({ path, type: "docs", tokens, status: "ok" });

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

function stubServer() {
  const puts: { pathname: string; body: unknown }[] = [];
  const repos: Record<string, { documents: ReturnType<typeof doc>[]; paths: string[] }> = {
    r1: { documents: [doc("docs/alpha.md", 10), doc("docs/beta.md", 20)], paths: ["docs/beta.md"] },
    r2: { documents: [doc("docs/gamma.md", 7)], paths: ["docs/gamma.md"] },
  };
  const agentContext = (repoId: string) => ({
    documents: repos[repoId]!.paths.map((p) =>
      attached(p, repos[repoId]!.documents.find((d) => d.path === p)!.tokens),
    ),
    inherited:
      repoId === "r1" ? [{ ...attached("docs/rules.md", 5), skills: [{ id: "s1", name: "Security" }] }] : [],
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input);
      if (url.pathname.startsWith("/repos/")) {
        const repoId = url.pathname.split("/")[2]!;
        return json({ search_roots: ["docs"], documents: repos[repoId]!.documents });
      }
      if (init?.method === "PUT") {
        const body = JSON.parse(String(init.body)) as { repo_id: string; paths: string[] };
        puts.push({ pathname: url.pathname, body });
        repos[body.repo_id]!.paths = body.paths;
        return json(agentContext(body.repo_id));
      }
      return json(agentContext(url.searchParams.get("repo_id")!));
    }),
  );
  return puts;
}

function renderTab() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ agents, context }}>
        {children}
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
  const view = render(<ContextTab agent={AGENT} />, { wrapper });
  return { switchRepo: () => view.rerender(<ContextTab agent={AGENT} />) };
}

const checkbox = (path: string) => screen.getByRole("checkbox", { name: `Attach ${path}` });

beforeEach(() => {
  active.repo = { id: "r1" };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("agent ContextTab", () => {
  it("loads and saves the attachments of the selected repository only", async () => {
    const puts = stubServer();
    const { switchRepo } = renderTab();

    expect(await screen.findByRole("checkbox", { name: "Attach docs/beta.md" })).toBeChecked();
    expect(checkbox("docs/alpha.md")).not.toBeChecked();
    expect(screen.getByRole("listitem", { name: "docs/rules.md, inherited from Security" })).toBeInTheDocument();
    expect(screen.getByText("≈ 25 tokens")).toBeInTheDocument();
    expect(screen.getByText("Attached documents are not used in reviews yet.")).toBeInTheDocument();

    fireEvent.click(checkbox("docs/alpha.md"));

    await waitFor(() =>
      expect(puts).toEqual([
        { pathname: "/agents/ag1/context", body: { repo_id: "r1", paths: ["docs/beta.md", "docs/alpha.md"] } },
      ]),
    );
    await waitFor(() => expect(screen.getByText("≈ 35 tokens")).toBeInTheDocument());
    expect(checkbox("docs/alpha.md")).toBeChecked();

    active.repo = { id: "r2" };
    switchRepo();

    expect(await screen.findByRole("checkbox", { name: "Attach docs/gamma.md" })).toBeChecked();
    expect(screen.queryByRole("checkbox", { name: "Attach docs/beta.md" })).not.toBeInTheDocument();
    expect(screen.getByText("≈ 7 tokens")).toBeInTheDocument();

    fireEvent.click(checkbox("docs/gamma.md"));
    await waitFor(() =>
      expect(puts[1]).toEqual({ pathname: "/agents/ag1/context", body: { repo_id: "r2", paths: [] } }),
    );
  });

  it("asks to select a repository when none is active", () => {
    active.repo = null;
    stubServer();
    renderTab();

    expect(screen.getByText("Select a repository to attach its documents.")).toBeInTheDocument();
  });
});
