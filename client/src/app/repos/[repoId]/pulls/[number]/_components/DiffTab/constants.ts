import type { SmartDiffRole } from "@devdigest/shared";

export const SMART_DIFF_ROLE_ORDER = [
  "core",
  "tests",
  "wiring",
  "docs",
  "boilerplate",
] as const satisfies readonly SmartDiffRole[];

export interface RoleMeta {
  labelKey: string;
  descriptionKey: string;
  color: string;
  collapsed: boolean;
}

export const ROLE_META: Record<SmartDiffRole, RoleMeta> = {
  core: {
    labelKey: "smartDiff.coreLabel",
    descriptionKey: "smartDiff.coreDescription",
    color: "var(--accent)",
    collapsed: false,
  },
  tests: {
    labelKey: "smartDiff.testsLabel",
    descriptionKey: "smartDiff.testsDescription",
    color: "var(--ok)",
    collapsed: false,
  },
  wiring: {
    labelKey: "smartDiff.wiringLabel",
    descriptionKey: "smartDiff.wiringDescription",
    color: "var(--warn)",
    collapsed: false,
  },
  docs: {
    labelKey: "smartDiff.docsLabel",
    descriptionKey: "smartDiff.docsDescription",
    color: "var(--info)",
    collapsed: true,
  },
  boilerplate: {
    labelKey: "smartDiff.boilerplateLabel",
    descriptionKey: "smartDiff.boilerplateDescription",
    color: "var(--text-muted)",
    collapsed: true,
  },
};
