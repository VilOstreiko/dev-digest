import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import type { PrBriefResponse, PrFile } from "@devdigest/shared";
import { api } from "@/lib/api";
import { fakeGet, makeBrief, makeResponse, messages } from "@/test/brief-fixtures";
import { renderWithProviders } from "@/test/render";
import { OverviewTab } from "./OverviewTab";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  api: { get: vi.fn(), post: vi.fn() },
}));

const FILES = [
  { path: "src/limit.ts", additions: 4, deletions: 0 },
  { path: "src/login.ts", additions: 1, deletions: 0 },
] as PrFile[];

const INTENT = {
  intent: {
    summary: "Stop brute force logins",
    in_scope: [],
    out_of_scope: [],
    pr_id: "pr1",
    head_sha: "abc123",
    confidence: "high",
    sources: [],
    model: null,
    derived_at: "2026-12-23T09:00:00.000Z",
    stale: false,
  },
};

const BLAST = {
  changed_symbols: [],
  downstream: [],
  summary: "",
  degraded: false,
  reason: null,
  index_status: "full",
  indexed_sha: "abc123",
  unindexed_symbols: [],
};

const server: { brief: PrBriefResponse; intent: () => unknown } = {
  brief: makeResponse(),
  intent: () => INTENT,
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-23T12:00:00.000Z"));
  server.brief = makeResponse();
  server.intent = () => INTENT;
  vi.mocked(api.get)
    .mockReset()
    .mockImplementation(
      fakeGet({
        "/pulls/pr1/brief": () => server.brief,
        "/pulls/pr1/intent": () => server.intent(),
        "/pulls/pr1/reviews": () => [],
        "/pulls/pr1/runs": () => [],
        "/pulls/pr1/blast-radius": () => BLAST,
        "/pulls/pr1/history": () => ({ history: [], degraded: false, reason: null }),
      }),
    );
  vi.mocked(api.post)
    .mockReset()
    .mockImplementation(async <T,>() => {
      server.brief = makeResponse({ generating: true });
      return server.brief as T;
    });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const tick = (ms = 1) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

async function open() {
  const onOpenFile = vi.fn();
  renderWithProviders(
    <OverviewTab
      prBody="PR description text"
      prId="pr1"
      repoId="repo1"
      repoFullName="acme/app"
      files={FILES}
      onOpenFile={onOpenFile}
    />,
    messages,
  );
  await tick();
  await tick();
  return onOpenFile;
}

const intentCard = () => screen.getByText("Intent").closest("section")!;
const follows = (first: Element, second: Element) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("OverviewTab", () => {
  it("shows Intent and Blast radius below the Generate button and no brief lists without a brief", async () => {
    await open();

    const generate = screen.getByRole("button", { name: "Generate brief" });
    expect(follows(generate, screen.getByText("Intent"))).toBe(true);
    expect(screen.getByText("Blast radius")).toBeInTheDocument();
    expect(screen.queryByText("Risk areas")).not.toBeInTheDocument();
    expect(screen.queryByText("Review focus — read these first")).not.toBeInTheDocument();
  });

  it("shows no brief lists after a failure without a previous brief", async () => {
    server.brief = makeResponse({ error: { code: "timeout", key: null } });
    await open();

    expect(screen.getByText("The generation took too long.")).toBeInTheDocument();
    expect(screen.getByText("Intent")).toBeInTheDocument();
    expect(screen.getByText("Blast radius")).toBeInTheDocument();
    expect(screen.queryByText("Risk areas")).not.toBeInTheDocument();
    expect(screen.queryByText("Review focus — read these first")).not.toBeInTheDocument();
  });

  it("adds the summary, risks and review focus when a generation finishes", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Generate brief" }));
    await tick();
    expect(screen.getByText("Risk areas")).toBeInTheDocument();
    expect(screen.queryByText("Limiter can be bypassed")).not.toBeInTheDocument();
    expect(document.querySelectorAll(".skeleton").length).toBeGreaterThanOrEqual(3);

    server.brief = makeResponse({ brief: makeBrief() });
    await tick(3_000);
    await tick();

    const summary = screen.getByText(makeBrief().summary);
    const intent = screen.getByText("Intent");
    const focus = screen.getByText("Review focus — read these first");
    expect(follows(summary, intent)).toBe(true);
    expect(follows(intent, focus)).toBe(true);
    expect(screen.getByText("Blast radius")).toBeInTheDocument();
    expect(intentCard()).toHaveTextContent("Risk areas");
    expect(intentCard()).toHaveTextContent("Limiter can be bypassed");
    expect(intentCard()).not.toHaveTextContent("Blast radius");
    expect(screen.getByRole("button", { name: "src/limit.ts:12" })).toBeInTheDocument();
  });

  it.each<[string, () => unknown, string | null]>([
    ["failed", () => Promise.reject(new Error("boom")), "Couldn't load the intent."],
    ["not derived", () => ({ intent: null }), "No intent derived for this PR yet."],
    ["loading", () => new Promise(() => {}), null],
  ])("keeps Risk areas in the Intent card when the intent is %s", async (_state, intent, text) => {
    server.intent = intent;
    server.brief = makeResponse({ brief: makeBrief() });
    await open();

    if (text) expect(intentCard()).toHaveTextContent(text);
    expect(intentCard()).toHaveTextContent("Risk areas");
    expect(intentCard()).toHaveTextContent("Limiter can be bypassed");
  });

  it.each<[string, PrFile[], boolean]>([
    ["has the file", [...FILES, { path: "src/new.ts", additions: 2, deletions: 0 } as PrFile], true],
    ["does not have the file", FILES, false],
  ])(
    "decides about an unknown file only when the refreshed list %s",
    async (_case, refreshed, found) => {
      server.brief = makeResponse({
        brief: makeBrief({ review_focus: [{ file: "src/new.ts", line: 7, reason: "New." }] }),
      });
      const onOpenFile = vi.fn();
      let finishRefresh = () => {};
      function Page() {
        const [list, setList] = React.useState({ files: FILES, refreshing: true });
        finishRefresh = () => setList({ files: refreshed, refreshing: false });
        return (
          <OverviewTab
            prBody={null}
            prId="pr1"
            repoId="repo1"
            repoFullName="acme/app"
            files={list.files}
            filesRefreshing={list.refreshing}
            onOpenFile={onOpenFile}
          />
        );
      }
      renderWithProviders(<Page />, messages);
      await tick();
      await tick();

      fireEvent.click(screen.getByRole("button", { name: "src/new.ts:7" }));
      await tick();
      expect(onOpenFile).not.toHaveBeenCalled();
      expect(screen.queryByText("File not in this PR's diff")).not.toBeInTheDocument();

      await act(async () => finishRefresh());
      await tick();

      if (found) {
        expect(onOpenFile).toHaveBeenCalledTimes(1);
        expect(onOpenFile).toHaveBeenCalledWith({ path: "src/new.ts", line: 7 });
        expect(screen.queryByText("File not in this PR's diff")).not.toBeInTheDocument();
      } else {
        expect(onOpenFile).not.toHaveBeenCalled();
        expect(screen.getByText("File not in this PR's diff")).toBeInTheDocument();
      }
    },
  );

  it("opens files of the diff and tells the user about any other file", async () => {
    server.brief = makeResponse({
      brief: makeBrief({
        risks: [{ ...makeBrief().risks[0]!, file_refs: ["src/login.ts:3-9"] }],
        review_focus: [
          { file: "src/limit.ts", line: 12, reason: "Key." },
          { file: "src/caller-only.ts", line: 5, reason: "Caller." },
        ],
      }),
    });
    const onOpenFile = await open();

    fireEvent.click(screen.getByRole("button", { name: "src/caller-only.ts:5" }));
    await tick();
    expect(onOpenFile).not.toHaveBeenCalled();
    expect(screen.getByText("File not in this PR's diff").closest('[role="status"]')).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "src/limit.ts:12" }));
    expect(onOpenFile).toHaveBeenLastCalledWith({ path: "src/limit.ts", line: 12 });
    fireEvent.click(screen.getByRole("button", { name: "src/login.ts:3-9" }));
    expect(onOpenFile).toHaveBeenLastCalledWith({ path: "src/login.ts", line: 3 });
  });
});
