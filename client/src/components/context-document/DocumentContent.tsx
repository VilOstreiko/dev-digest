import React from "react";
import { Markdown } from "@devdigest/ui";

export function DocumentContent({ content }: { content: string }) {
  return <Markdown>{content}</Markdown>;
}
