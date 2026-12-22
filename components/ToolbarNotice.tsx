"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import type { ToolbarNoticeConfig } from "@/lib/server/toolbarNotice";

export const TOOLBAR_NOTICE_STORAGE_KEY = "affentrader_toolbar_notice_dismissed_at";

export function isToolbarNoticeDismissed(
  cooldownHours: number,
  nowMs: number = Date.now(),
): boolean {
  try {
    const raw = window.localStorage.getItem(TOOLBAR_NOTICE_STORAGE_KEY);
    if (!raw) return false;
    const dismissedAt = Number(raw);
    if (!Number.isFinite(dismissedAt) || dismissedAt <= 0) return false;
    return nowMs - dismissedAt < cooldownHours * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

export function ToolbarNotice({
  notice,
}: {
  notice?: ToolbarNoticeConfig | null;
}) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!notice) {
      setVisible(false);
      return;
    }
    setVisible(!isToolbarNoticeDismissed(notice.cooldownHours));
  }, [notice]);

  if (!notice || !visible) return null;

  const handleDismiss = () => {
    try {
      window.localStorage.setItem(TOOLBAR_NOTICE_STORAGE_KEY, String(Date.now()));
    } catch {
      // Ignore storage errors in restricted browsing contexts
    }
    setVisible(false);
  };

  return (
    <div
      className="toolbar-notice-pill"
      role="region"
      aria-label={notice.tag}
    >
      <a
        href={notice.url}
        target="_blank"
        rel="noopener noreferrer sponsored"
        className="toolbar-notice-link"
        title={notice.title}
      >
        <span className="toolbar-notice-tag">{notice.tag}</span>
        <span className="toolbar-notice-dot" aria-hidden="true" />
        {notice.lead ? (
          <span className="toolbar-notice-lead">{notice.lead}</span>
        ) : null}
        {notice.detail ? (
          <span className="toolbar-notice-detail">{notice.detail}</span>
        ) : null}
        <strong className="toolbar-notice-highlight">{notice.highlight}</strong>
        {notice.suffix ? (
          <span className="toolbar-notice-suffix">{notice.suffix}</span>
        ) : null}
        <span className="toolbar-notice-arrow" aria-hidden="true">
          →
        </span>
      </a>
      <button
        type="button"
        className="toolbar-notice-close"
        aria-label={`Hinweis für ${notice.cooldownHours} Stunden ausblenden`}
        title={`Für ${notice.cooldownHours} Std. ausblenden`}
        onClick={handleDismiss}
      >
        <X size={12} />
      </button>
    </div>
  );
}
