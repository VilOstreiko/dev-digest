import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import type { PrBriefError, PrBriefResponse, ReviewRecord, RunSummary } from "@devdigest/shared";
import { api } from "@/lib/api";
import {
  fakeGet,
  makeBrief,
  makeFinding,
  makeResponse,
  makeReview,
  makeRun,
  messages,
} from "@/test/brief-fixtures";
import { renderWithProviders } from "@/test/render";
import { BriefSummary } from "./BriefSummary";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  api: { get: vi.fn(), post: vi.fn() },
}));

const server: { brief: PrBriefResponse; reviews: ReviewRecord[]; runs: RunSummary[] } = {
  brief: makeResponse(),
  reviews: [],
  runs: [],
};

beforeEach(() => {
  vi.useFakeTimers();
  server.brief = makeResponse();
  server.reviews = [];
  server.runs = [];
  vi.mocked(api.get)
    .mockReset()
    .mockImplementation(
      fakeGet({
        "/pulls/pr1/brief": () => server.brief,
        "/pulls/pr1/reviews": () => server.reviews,
        "/pulls/pr1/runs": () => server.runs,
      }),
    );
  vi.mocked(api.post)
    .mockReset()
    .mockImplementation(async <T,>() => {
      server.brief = { ...server.brief, generating: true, error: null };
      return server.brief as T;
    });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const tick = (ms = 1) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const button = (name: string) => screen.queryByRole("button", { name });
const skeleton = () => document.querySelector(".skeleton");
const SUMMARY = makeBrief().summary;

async function open(catalogue: typeof messages = messages) {
  const view = renderWithProviders(<BriefSummary prId="pr1" />, catalogue);
  await tick();
  await tick();
  return view;
}

async function press(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
  await tick();
}

describe("BriefSummary", () => {
  it("generates a brief from the empty state and shows it without a reload", async () => {
    await open();
    expect(button("Generate brief")).toBeInTheDocument();
    expect(skeleton()).toBeNull();

    await press("Generate brief");
    expect(api.post).toHaveBeenCalledWith("/pulls/pr1/brief");
    expect(skeleton()).not.toBeNull();
    expect(button("Generate brief")).not.toBeInTheDocument();

    server.brief = makeResponse({ brief: makeBrief() });
    await tick(3_000);
    await tick();
    expect(screen.getByText(SUMMARY)).toBeInTheDocument();
    expect(skeleton()).toBeNull();
    expect(screen.queryByText("Stale")).not.toBeInTheDocument();
  });

  it("marks an outdated brief as stale and replaces it on refresh", async () => {
    server.brief = makeResponse({ brief: makeBrief({ summary: "Old summary.", stale: true }) });
    await open();
    expect(screen.getByText("Old summary.")).toBeInTheDocument();
    expect(screen.getByText("Stale")).toBeInTheDocument();

    await press("Refresh brief");
    expect(api.post).toHaveBeenCalledWith("/pulls/pr1/brief");
    expect(screen.queryByText("Old summary.")).not.toBeInTheDocument();
    expect(skeleton()).not.toBeNull();

    server.brief = makeResponse({ brief: makeBrief({ summary: "New summary." }) });
    await tick(3_000);
    await tick();
    expect(screen.getByText("New summary.")).toBeInTheDocument();
    expect(screen.queryByText("Stale")).not.toBeInTheDocument();
  });

  it("shows a skeleton for a generation that was already running when the page opened", async () => {
    server.brief = makeResponse({ generating: true, brief: makeBrief({ stale: true }) });
    await open();

    expect(skeleton()).not.toBeNull();
    expect(screen.queryByText(SUMMARY)).not.toBeInTheDocument();
    expect(button("Generate brief")).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("names the missing key, offers Retry and hides it once a generation runs again", async () => {
    server.brief = makeResponse({ error: { code: "missing_api_key", key: "OPENROUTER_API_KEY" } });
    await open();
    expect(screen.getByText(/OPENROUTER_API_KEY/)).toBeInTheDocument();
    expect(button("Generate brief")).not.toBeInTheDocument();

    await press("Retry");
    expect(api.post).toHaveBeenCalledWith("/pulls/pr1/brief");
    expect(skeleton()).not.toBeNull();
    expect(screen.queryByText(/OPENROUTER_API_KEY/)).not.toBeInTheDocument();
  });

  it.each<[PrBriefError["code"], string]>([
    ["timeout", "The generation took too long."],
    ["rate_limited", "The model provider rate limit was reached."],
    ["provider_error", "The model provider request failed."],
    ["invalid_answer", "The model's answer was not valid."],
    ["internal_error", "The generation failed."],
  ])("keeps the previous brief next to the reason of a %s failure", async (code, reason) => {
    server.brief = makeResponse({ error: { code, key: null }, brief: makeBrief() });
    await open();

    expect(screen.getByText(reason)).toBeInTheDocument();
    expect(button("Retry")).toBeInTheDocument();
    expect(screen.getByText(SUMMARY)).toBeInTheDocument();
  });

  it("names every limited input, documents by their path", async () => {
    server.brief = makeResponse({
      brief: makeBrief({
        missing: [
          { kind: "intent", path: null, reason: "outdated" },
          { kind: "blast", path: null, reason: "incomplete" },
          { kind: "description", path: null, reason: "missing" },
          { kind: "files", path: null, reason: "shortened" },
          { kind: "document", path: "docs/security.md", reason: "left_out" },
          { kind: "document", path: "docs/api.md", reason: "too_large" },
        ],
      }),
    });
    await open();

    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Intent: outdated",
      "Blast radius: incomplete",
      "PR description: missing",
      "Changed files: shortened",
      "docs/security.md: left out",
      "docs/api.md: too large",
    ]);
  });

  it("shows the newest review with a verdict around the brief's own summary", async () => {
    server.brief = makeResponse({ brief: makeBrief() });
    server.reviews = [
      makeReview({
        id: "old",
        run_id: "run-old",
        agent_name: "Old Reviewer",
        verdict: "approve",
        score: 91,
        created_at: "2026-12-20T10:00:00.000Z",
      }),
      makeReview({
        id: "no-verdict",
        run_id: null,
        agent_name: "Summary Agent",
        verdict: null,
        score: null,
        created_at: "2026-12-23T09:00:00.000Z",
      }),
      makeReview({
        findings: [
          makeFinding({ id: "a", severity: "CRITICAL" }),
          makeFinding({ id: "b", severity: "CRITICAL", dismissed_at: "2026-12-22T11:00:00.000Z" }),
          makeFinding({ id: "c", severity: "WARNING" }),
        ],
      }),
    ];
    server.runs = [makeRun({ run_id: "run-old", cost_usd: 9.99 }), makeRun()];
    await open();

    expect(screen.getByText("Request changes")).toBeInTheDocument();
    expect(screen.getByText("42")).toBeInTheDocument();
    expect(screen.getByText("PR SCORE")).toBeInTheDocument();
    expect(screen.getByText("3 findings · 1 blockers")).toBeInTheDocument();
    expect(screen.getByText("Security Reviewer")).toBeInTheDocument();
    expect(screen.getByText("$0.014 · 8k→1.3k")).toBeInTheDocument();
    expect(screen.getByText(SUMMARY)).toBeInTheDocument();
    expect(screen.queryByText("Summary written by the review.")).not.toBeInTheDocument();
    expect(screen.queryByText("Approve")).not.toBeInTheDocument();
  });

  it("adds the verdict when a review finishes and follows its deletion, without a reload", async () => {
    server.brief = makeResponse({ brief: makeBrief() });
    await open();
    expect(screen.getByText(SUMMARY)).toBeInTheDocument();
    expect(screen.queryByText("PR SCORE")).not.toBeInTheDocument();
    expect(screen.queryByText(/Request changes|Approve/)).not.toBeInTheDocument();

    server.reviews = [makeReview()];
    server.runs = [makeRun()];
    await tick(15_000);
    await tick();
    expect(screen.getByText("Request changes")).toBeInTheDocument();
    expect(screen.getByText("42")).toBeInTheDocument();

    server.reviews = [];
    await tick(15_000);
    await tick();
    expect(screen.queryByText("Request changes")).not.toBeInTheDocument();
    expect(screen.queryByText("42")).not.toBeInTheDocument();
    expect(screen.getByText(SUMMARY)).toBeInTheDocument();
  });

  it("shows markup in the model's summary as plain text", async () => {
    const summary = '**Bold** [link](https://evil.example) <img src="x"> <a href="#">a</a>';
    server.brief = makeResponse({ brief: makeBrief({ summary }) });
    await open();

    expect(screen.getByText(summary)).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "x" })).not.toBeInTheDocument();
    expect(document.querySelector("img, strong, a")).toBeNull();
  });

  it("takes its labels from the brief message catalogue", async () => {
    server.brief = makeResponse({
      error: { code: "timeout", key: null },
    });
    await open({
      ...messages,
      brief: {
        ...messages.brief,
        title: "Catalogue title",
        retry: "Catalogue retry",
        failure: { ...messages.brief.failure, timeout: "Catalogue timeout" },
      },
    });

    expect(screen.getByRole("region", { name: "Catalogue title" })).toBeInTheDocument();
    expect(screen.getByText("Catalogue timeout")).toBeInTheDocument();
    expect(button("Catalogue retry")).toBeInTheDocument();
  });
});
