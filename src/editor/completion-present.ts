import type { DiagramType } from "../analysis/diagram-type";
import {
  arrowDetail,
  configKeyLabel,
  configValueLabel,
  directionDetail,
  keywordDetail,
  symbolKindLabel,
  t,
  templateLabel,
} from "../i18n";
import type { CompletionCandidate } from "./completion-model";

/** Secondary label (alias, template name or localized config name). */
export function completionDisplayName(
  candidate: CompletionCandidate,
): string | undefined {
  if (candidate.name) return candidate.name;
  if (candidate.kind === "template" && candidate.template) {
    return templateLabel(candidate.template);
  }
  if (candidate.group === "init-key" && candidate.configKey) {
    return configKeyLabel(candidate.configKey) ?? candidate.configKey;
  }
  if (candidate.group === "init-value" && candidate.configValue) {
    return configValueLabel(candidate.configValue) ?? candidate.configValue;
  }
  return undefined;
}

/** Localized detail text shared by all three completion surfaces. */
export function completionDetail(
  candidate: CompletionCandidate,
  diagramType: DiagramType | null,
): string {
  switch (candidate.group) {
    case "style-property":
      return t("completion.styleAttribute");
    case "style-value":
      return t("completion.styleValue");
    case "color-picker":
      return t("color.moreColors");
    case "init-key":
      return t("completion.initKey");
    case "init-value":
      return t("completion.initValue");
    case "direction":
      return directionDetail(candidate.label);
    default:
      break;
  }
  if (candidate.kind === "symbol" && candidate.symbol) {
    return t("completion.symbolDetail", {
      kind: symbolKindLabel(candidate.symbol.kind),
      line: candidate.symbol.line,
    });
  }
  if (candidate.kind === "arrow") {
    return arrowDetail(candidate.label, diagramType);
  }
  if (candidate.kind === "template" && candidate.template) {
    return t("completion.templateDetail");
  }
  if (candidate.kind === "keyword") return keywordDetail(candidate.label);
  return candidate.kind;
}
