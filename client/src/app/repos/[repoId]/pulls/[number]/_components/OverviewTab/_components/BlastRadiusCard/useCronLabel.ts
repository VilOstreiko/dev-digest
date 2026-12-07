import { useTranslations } from "next-intl";
import { describeCron } from "./helpers";

export function useCronLabel(): (cron: string) => string {
  const t = useTranslations("blast");
  return (cron) => {
    const { name, frequency } = describeCron(cron);
    if (!frequency) return name;
    return t("cron.label", {
      name,
      frequency: t(`cron.frequency.${frequency.key}`, { count: frequency.count ?? 0 }),
    });
  };
}
