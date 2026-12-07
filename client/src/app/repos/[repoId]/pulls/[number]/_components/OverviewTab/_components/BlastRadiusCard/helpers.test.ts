import { describe, it, expect } from "vitest";
import { describeCron } from "./helpers";

describe("describeCron", () => {
  it("treats job entries as on-demand background jobs named by their kind", () => {
    expect(describeCron("job:clone")).toEqual({ name: "clone", frequency: { key: "onDemand" } });
  });

  it.each([
    ["* * * * *", { key: "everyMinute" }],
    ["*/5 * * * *", { key: "everyNMinutes", count: 5 }],
    ["0 * * * *", { key: "hourly" }],
    ["30 */6 * * *", { key: "everyNHours", count: 6 }],
    ["0 3 * * *", { key: "daily" }],
    ["0 9 * * 1", { key: "weekly" }],
    ["0 0 1 * *", { key: "monthly" }],
  ])("reads %s as a known frequency", (expr, frequency) => {
    expect(describeCron(expr)).toEqual({ name: expr, frequency });
  });

  it.each(["15 2 1-7 * MON", "0 0 1 1 *", "0 0 * * * *", "nightly"])(
    "keeps %s without a frequency",
    (expr) => {
      expect(describeCron(expr)).toEqual({ name: expr, frequency: null });
    },
  );
});
