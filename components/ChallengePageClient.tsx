"use client";
import { useEffect } from "react";
import { ArrowLeft, LineChart } from "lucide-react";
import { AffenMark } from "./BrandMark";
import { ChallengeView } from "./ChallengeView";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";

export function ChallengePageClient() {
  const theme = useWorkspaceStore((s) => s.theme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  return (
    <div className="challenge-page-shell">
      <header className="challenge-page-header">
        <div className="challenge-page-header-inner">
          <a href="/" className="challenge-brand-link">
            <AffenMark size={28} variant="tile" />
            <div>
              <strong>AffenTerminal</strong>
              <span>r/wallstreetbetsGER Challenge</span>
            </div>
          </a>
          <div className="challenge-header-actions">
            <a href="/" className="button small">
              <ArrowLeft size={14} />
              Zum Chart
            </a>
            <a href="/?challenge=1" className="button primary small">
              <LineChart size={14} />
              Im Chart traden
            </a>
          </div>
        </div>
      </header>
      <main className="challenge-page-main">
        <ChallengeView />
      </main>
      <footer className="challenge-page-footer">
        <span>Virtuelles Paper-Trading-Spiel ohne echtes Geld · Keine Anlageberatung</span>
        <nav aria-label="Rechtliches">
          <a href="/risikohinweis">Risikohinweis</a>
          <a href="/impressum">Impressum</a>
          <a href="/datenschutz">Datenschutz</a>
        </nav>
      </footer>
    </div>
  );
}
