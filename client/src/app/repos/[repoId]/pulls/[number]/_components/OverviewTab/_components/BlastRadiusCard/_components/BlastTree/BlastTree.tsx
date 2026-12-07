"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, MonoLink } from "@devdigest/ui";
import type { DownstreamImpact } from "@devdigest/shared";
import { useCronLabel } from "../../useCronLabel";
import { DEPTH_INDENT_PX } from "./constants";
import { callerHref, callerKey, callerLabel, symbolKey } from "./helpers";
import { s } from "./styles";

interface BlastTreeProps {
  downstream: DownstreamImpact[];
  repoFullName: string | null;
  indexedSha: string | null;
}

export function BlastTree({ downstream, repoFullName, indexedSha }: BlastTreeProps) {
  const t = useTranslations("blast");
  const cronLabel = useCronLabel();
  const [collapsed, setCollapsed] = React.useState<ReadonlySet<string>>(new Set());

  const toggle = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <div style={s.list}>
      {downstream.map((item) => {
        const key = symbolKey(item);
        const open = !collapsed.has(key);
        const Chevron = open ? Icon.ChevronDown : Icon.ChevronRight;
        return (
          <div key={key} style={s.row}>
            <div style={s.head}>
              <button
                type="button"
                style={s.toggle}
                aria-expanded={open}
                aria-label={t("toggleSymbol", { name: item.symbol })}
                onClick={() => toggle(key)}
              >
                <Chevron size={14} />
              </button>
              <span style={s.symbolIcon}>
                <Icon.Code size={14} />
              </span>
              <span className="mono" style={s.name}>
                {item.symbol}
              </span>
              {item.kind && <span style={s.kind}>{item.kind}</span>}
              <span style={s.count}>{t("callerCount", { count: item.callers.length })}</span>
            </div>
            {open && (
              <div style={s.body}>
                {item.callers.length === 0 ? (
                  <span style={s.empty}>{t("noCallers")}</span>
                ) : (
                  <div style={s.callers}>
                    {item.callers.map((caller) => {
                      const href = callerHref(repoFullName, indexedSha, caller);
                      const label = callerLabel(caller);
                      const indent = caller.depth === 2 ? DEPTH_INDENT_PX : 0;
                      return (
                        <div key={callerKey(caller)} style={{ ...s.caller, marginLeft: indent }}>
                          <span style={s.callerIcon}>
                            <Icon.CornerDownRight size={13} />
                          </span>
                          {href ? (
                            <MonoLink href={href}>{label}</MonoLink>
                          ) : (
                            <span className="mono">{label}</span>
                          )}
                          {caller.depth === 2 && caller.via && (
                            <span style={s.via}>{t("via", { name: caller.via })}</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                {item.endpoints_affected.length > 0 && (
                  <div style={s.chips}>
                    {item.endpoints_affected.map((endpoint) => (
                      <span key={endpoint} style={s.endpointChip}>
                        <Icon.Globe size={13} />
                        {endpoint}
                      </span>
                    ))}
                  </div>
                )}
                {item.crons_affected.length > 0 && (
                  <div style={s.chips}>
                    {item.crons_affected.map((cron) => (
                      <span key={cron} style={s.cronChip}>
                        <Icon.Clock size={13} />
                        {cronLabel(cron)}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
