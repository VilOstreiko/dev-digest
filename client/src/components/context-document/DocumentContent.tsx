import React from "react";
import { Markdown } from "@devdigest/ui";
import styles from "./DocumentContent.module.css";

export function DocumentContent({ content }: { content: string }) {
  return (
    <div className={styles.document}>
      <Markdown>{content}</Markdown>
    </div>
  );
}
