import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NAV, resolveHref } from "../../vendor/ui/nav";
import { Sidebar } from "../../vendor/ui/shell/Sidebar";
import { activeKeyFor } from "./helpers";

afterEach(cleanup);

describe("Project Context navigation", () => {
  it("shows the item in the Workspace group, linking to the selected repository's page", () => {
    const item = NAV.find((g) => g.section === "WORKSPACE")!.items.find((i) => i.label === "Project Context")!;
    expect(resolveHref(item.href, "r1")).toBe("/repos/r1/context");
    expect(activeKeyFor("/repos/r1/context")).toBe(item.key);

    render(<Sidebar ctx={{ repoId: "r1" }} />);

    expect(screen.getByRole("link", { name: "Project Context" })).toHaveAttribute("href", "/repos/r1/context");
  });
});
