import React from "react";
import { Badge } from "@devdigest/ui";
import { badgeTint } from "./helpers";

export function DocumentTypeBadge({ type }: { type: string | null }) {
  if (!type) return null;
  return <Badge {...badgeTint(type)}>{type}</Badge>;
}
