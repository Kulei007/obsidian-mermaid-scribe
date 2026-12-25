import { Notice } from "obsidian";
import { t } from "./i18n";
import { UPDATE_NOTICE_DURATION_MS } from "./release-notes";
import type MermaidScribePlugin from "./main";

/**
 * A one-shot post-update notice. It never fetches anything; only the view
 * button opens the online release-notes dialog through `onView`.
 */
export function showUpdateNotice(
  plugin: MermaidScribePlugin,
  version: string,
  onView: () => void,
): void {
  let timer: number | null = null;
  let remaining = UPDATE_NOTICE_DURATION_MS;
  let startedAt = 0;
  let dismissed = false;

  const fragment = createFragment((container) => {
    const content = container.createDiv({
      cls: "mermaid-scribe-update-notice-content",
    });
    const header = content.createDiv({
      cls: "mermaid-scribe-update-notice-header",
    });
    header.createSpan({
      cls: "mermaid-scribe-update-notice-name",
      text: "Mermaid Scribe",
    });
    header.createSpan({
      cls: "mermaid-scribe-update-notice-version",
      text: version,
    });
    content.createDiv({
      cls: "mermaid-scribe-update-notice-description",
      text: t("update.notice.description"),
    });
    const actions = content.createDiv({
      cls: "mermaid-scribe-update-notice-actions",
    });
    actions.createEl("button", {
      cls: "mod-cta mermaid-scribe-update-notice-view",
      attr: { type: "button" },
      text: t("update.notice.view"),
    });
    actions.createEl("button", {
      cls: "mermaid-scribe-update-notice-dismiss",
      attr: { type: "button" },
      text: t("update.notice.dismiss"),
    });
  });

  const notice = new Notice(fragment, 0);
  notice.messageEl.addClass("mermaid-scribe-update-notice");
  // Obsidian 1.16 wraps messageEl in a narrower `.notice` host. Mark only
  // that dedicated per-notice host so the layout can size itself safely
  // without affecting other notices.
  if (
    notice.containerEl !== notice.messageEl &&
    notice.containerEl.classList.contains("notice")
  ) {
    notice.containerEl.addClass("mermaid-scribe-update-notice-host");
  }
  const viewButton = notice.messageEl.querySelector<HTMLButtonElement>(
    ".mermaid-scribe-update-notice-view",
  );
  const dismissButton = notice.messageEl.querySelector<HTMLButtonElement>(
    ".mermaid-scribe-update-notice-dismiss",
  );

  const clearTimer = (): void => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
  };

  const dismiss = (): void => {
    if (dismissed) return;
    dismissed = true;
    clearTimer();
    notice.hide();
  };

  const schedule = (): void => {
    if (dismissed || remaining <= 0) return;
    startedAt = Date.now();
    timer = window.setTimeout(dismiss, remaining);
  };

  const pause = (): void => {
    if (timer === null) return;
    remaining = Math.max(0, remaining - (Date.now() - startedAt));
    clearTimer();
  };

  const resume = (): void => {
    if (!dismissed && timer === null) schedule();
  };

  viewButton?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    dismiss();
    onView();
  });
  dismissButton?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    dismiss();
  });
  notice.messageEl.addEventListener("mouseenter", pause);
  notice.messageEl.addEventListener("mouseleave", resume);
  plugin.register(() => {
    dismissed = true;
    clearTimer();
    notice.hide();
  });
  schedule();
}
