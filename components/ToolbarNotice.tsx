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
    <aside
      className="sidebar-notice-card"
      aria-label={notice.tag}
    >
      <div className="sidebar-notice-header">
        <span className="sidebar-notice-tag">
          <span className="sidebar-notice-dot" aria-hidden="true" />
          {notice.tag}
        </span>
        <button
          type="button"
          className="sidebar-notice-close"
          aria-label={`Hinweis für ${notice.cooldownHours} Stunden ausblenden`}
          title={`Für ${notice.cooldownHours} Std. ausblenden`}
          onClick={handleDismiss}
        >
          <X size={13} />
        </button>
      </div>
      <a
        href={notice.url}
        target="_blank"
        rel="noopener noreferrer sponsored"
        className="sidebar-notice-body"
        title={notice.title}
      >
        {notice.lead ? (
          <div className="sidebar-notice-lead">{notice.lead}</div>
        ) : null}
        {notice.detail ? (
          <p className="sidebar-notice-detail">{notice.detail}</p>
        ) : null}
        <div className="sidebar-notice-footer">
          <strong className="sidebar-notice-highlight">{notice.highlight}</strong>
          <span className="sidebar-notice-cta">
            {notice.suffix || "Ansehen"} <span className="sidebar-notice-arrow" aria-hidden="true">→</span>
          </span>
        </div>
      </a>
    </aside>
  );
}
