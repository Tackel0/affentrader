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

function NoticeFeatherIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="19"
      height="19"
      fill="none"
      aria-hidden="true"
      className="sidebar-notice-feather-svg"
    >
      <path
        d="M19.5 4.5C14.8 4.6 10.6 7.1 8.1 11.1L5.2 15.8C4.8 16.5 5.3 17.3 6.1 17.2L10.3 16.6C14.6 16 18.2 12.8 19.3 8.6L19.9 5.5C20 4.9 19.8 4.5 19.5 4.5Z"
        fill="currentColor"
        fillOpacity="0.24"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M18.2 5.8L4.5 19.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M11.5 12.5H15.5M9 15H12.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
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
      data-accent={notice.accent ?? "emerald"}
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
        <div className={notice.icon === "feather" ? "sidebar-notice-main has-icon" : "sidebar-notice-main"}>
          {notice.icon === "feather" ? (
            <span className="sidebar-notice-badge" aria-hidden="true">
              <NoticeFeatherIcon />
            </span>
          ) : null}
          <div className="sidebar-notice-copy">
            {notice.lead ? (
              <div className="sidebar-notice-lead">{notice.lead}</div>
            ) : null}
            {notice.detail ? (
              <p className="sidebar-notice-detail">{notice.detail}</p>
            ) : null}
          </div>
        </div>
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
