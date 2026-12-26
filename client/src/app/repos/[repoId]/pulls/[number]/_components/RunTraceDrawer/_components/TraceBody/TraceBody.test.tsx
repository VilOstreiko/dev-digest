import { describe, it, expect, afterEach } from "vitest";
import { screen, cleanup, fireEvent } from "@testing-library/react";
import type { RunTrace } from "@devdigest/shared";
import messages from "../../../../../../../../../../messages/en/runs.json";
import { renderWithProviders } from "@/test/render";
import { TraceBody } from "./TraceBody";

afterEach(cleanup);

const TRACE: RunTrace = {
  config: { agent: "Security", version: "1", provider: "openai", model: "gpt-4.1", pr: 482, source: "local" },
  stats: { duration_ms: 8200, tokens_in: 12000, tokens_out: 1500, cost_usd: 0.06, findings: 0, grounding: "0/0 passed" },
  prompt_assembly: { system: "You are a reviewer.", specs: null, user: "Review PR #482" },
  tool_calls: [],
  raw_output: "{}",
  memory_pulled: [],
  specs_read: [],
  log: [],
};

const SPECS_LABEL = "Project context — attached specs (untrusted)";

function renderTrace(trace: RunTrace) {
  renderWithProviders(<TraceBody trace={trace} findings={[]} />, { runs: messages });
}

describe("TraceBody", () => {
  it("lists each sent document with its token count and no others", () => {
    renderTrace({
      ...TRACE,
      specs_read: ["specs/rules.md", "docs/api.md"],
      spec_tokens: { "specs/rules.md": 1234, "docs/api.md": 1 },
    });

    expect(screen.getAllByText(/\.md/).map((el) => el.textContent)).toEqual([
      "specs/rules.md · 1,234 tokens",
      "docs/api.md · 1 token",
    ]);
  });

  it("shows the sent project context as plain text in Prompt assembly", () => {
    const specs = '<untrusted source="specs/rules.md">\n# Title\n\nModule **api** does not import db directly.\n</untrusted>';
    renderTrace({ ...TRACE, prompt_assembly: { ...TRACE.prompt_assembly, specs } });
    const sentText = () => screen.queryByText((_, el) => el?.tagName === "PRE" && el.textContent === specs);

    fireEvent.click(screen.getByText("Prompt assembly"));
    expect(sentText()).not.toBeInTheDocument();
    fireEvent.click(screen.getByText(SPECS_LABEL));

    expect(sentText()).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Title" })).not.toBeInTheDocument();
  });

  it("opens a trace stored without token counts or project context", () => {
    renderTrace({ ...TRACE, specs_read: ["specs/rules.md"] });

    expect(screen.getByText("specs/rules.md")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Prompt assembly"));
    expect(screen.getByText("User / diff (dynamic)")).toBeInTheDocument();
    expect(screen.queryByText(SPECS_LABEL)).not.toBeInTheDocument();
  });
});
