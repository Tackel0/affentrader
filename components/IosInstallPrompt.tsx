"use client";
import { useEffect, useState } from "react";
import { CheckCircle2, Copy, Download, PlusSquare, Share, Smartphone, X } from "lucide-react";
import { useChartStore } from "@/stores/useChartStore";
import { usePwa } from "@/hooks/usePwa";
import { dismissIosInstall, shouldAutoPromptIosInstall } from "@/lib/pwa";
import { AffenMark } from "./BrandMark";
import { Modal } from "./ui";

const AUTO_PROMPT_DELAY_MS = 1500;

/**
 * Automatic iOS Safari install popup banner + interactive step-by-step iPhone PWA install dialog.
 * Also triggered directly via `?install=ios` (e.g. from the GitHub README install button),
 * the main menu, or the Command Palette.
 */
export function IosInstallPrompt() {
  const modalOpen = useChartStore((s) => s.pwaInstallOpen);
  const pwa = usePwa();
  const [bannerVisible, setBannerVisible] = useState(false);

  useEffect(() => {
    if (!shouldAutoPromptIosInstall()) return;
    const timer = window.setTimeout(() => {
      if (shouldAutoPromptIosInstall() && !useChartStore.getState().pwaInstallOpen) {
        setBannerVisible(true);
      }
    }, AUTO_PROMPT_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, []);

  const closeModal = (rememberDismiss = false) => {
    if (rememberDismiss) dismissIosInstall();
    setBannerVisible(false);
    useChartStore.getState().set({ pwaInstallOpen: false });
  };

  const dismissBanner = () => {
    dismissIosInstall();
    setBannerVisible(false);
  };

  const copyInstallUrl = () => {
    const url = typeof window !== "undefined" ? `${window.location.origin}/?install=ios` : "/?install=ios";
    void navigator.clipboard?.writeText(url).then(
      () => useChartStore.getState().toast("Safari-Link kopiert", "In iPhone Safari einfügen, um die App zu installieren.", "success"),
      () => useChartStore.getState().toast("Link", url, "info"),
    );
  };

  return (
    <>
      {bannerVisible && !modalOpen && !pwa.standalone ? (
        <aside className="ios-install-banner" role="region" aria-label="iPhone App installieren">
          <div className="ios-install-banner-lead">
            <AffenMark size={38} variant="tile" />
            <div className="ios-install-banner-copy">
              <strong>Als iPhone-App installieren</strong>
              <span>Vollbild-Charts ohne Safari-Leiste</span>
            </div>
          </div>
          <div className="ios-install-banner-actions">
            <button
              type="button"
              className="button primary ios-install-cta"
              onClick={() => {
                setBannerVisible(false);
                useChartStore.getState().set({ pwaInstallOpen: true });
              }}
            >
              Installieren
            </button>
            <button
              type="button"
              className="icon-button ios-install-dismiss"
              aria-label="Installationshinweis schließen"
              onClick={dismissBanner}
            >
              <X size={16} />
            </button>
          </div>
        </aside>
      ) : null}

      {modalOpen ? (
        <Modal
          title="Auf iPhone installieren (PWA)"
          onClose={() => closeModal(false)}
          className="ios-install-modal"
        >
          <div className="ios-install-body">
            <div className="ios-install-hero">
              <AffenMark size={46} variant="tile" />
              <div className="ios-install-hero-copy">
                <strong>AffenTerminal · TradingLook</strong>
                <span className="muted">
                  <Smartphone size={13} aria-hidden="true" /> Home-Bildschirm App für iOS &amp; iPadOS
                </span>
              </div>
            </div>

            {pwa.standalone ? (
              <div className="ios-install-notice positive" role="status">
                <CheckCircle2 size={16} aria-hidden="true" />
                <span>Die App ist bereits installiert und läuft im Vollbildmodus.</span>
              </div>
            ) : pwa.ios && !pwa.iosSafari ? (
              <div className="ios-install-notice warning" role="status">
                <span>
                  Du nutzt gerade nicht Safari. Auf dem iPhone funktioniert <strong>„Zum Home-Bildschirm“</strong> am besten direkt in <strong>Safari</strong>.
                </span>
                <button type="button" className="button small" onClick={copyInstallUrl}>
                  <Copy size={13} aria-hidden="true" /> Link für Safari kopieren
                </button>
              </div>
            ) : !pwa.ios ? (
              <div className="ios-install-notice" role="status">
                <span>
                  Öffne diese Seite auf deinem <strong>iPhone in Safari</strong>, um die App direkt auf den Home-Bildschirm zu installieren.
                </span>
                <div className="ios-install-notice-actions">
                  <button type="button" className="button small" onClick={copyInstallUrl}>
                    <Copy size={13} aria-hidden="true" /> iPhone-Link kopieren
                  </button>
                  {pwa.installable ? (
                    <button
                      type="button"
                      className="button primary small"
                      onClick={() => {
                        void pwa.install();
                        closeModal(false);
                      }}
                    >
                      <Download size={13} aria-hidden="true" /> Hier installieren
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}

            <ol className="ios-install-steps">
              <li>
                <span className="ios-step-icon" aria-hidden="true">
                  <Share size={18} />
                </span>
                <div>
                  <strong>1. Teilen-Symbol tippen</strong>
                  <p>Unten in der Safari-Menüleiste auf das Teilen-Symbol (Quadrat mit Pfeil nach oben) tippen.</p>
                </div>
              </li>
              <li>
                <span className="ios-step-icon" aria-hidden="true">
                  <PlusSquare size={18} />
                </span>
                <div>
                  <strong>2. „Zum Home-Bildschirm“ wählen</strong>
                  <p>Im Teilen-Menü etwas nach unten scrollen und auf „Zum Home-Bildschirm“ tippen.</p>
                </div>
              </li>
              <li>
                <span className="ios-step-icon" aria-hidden="true">
                  <CheckCircle2 size={18} />
                </span>
                <div>
                  <strong>3. Oben rechts auf „Hinzufügen“ tippen</strong>
                  <p>Die App erscheint als eigenes Icon auf deinem Home-Bildschirm und startet im Vollbildmodus.</p>
                </div>
              </li>
            </ol>

            <div className="modal-actions ios-install-footer">
              {!pwa.standalone ? (
                <button type="button" className="button" onClick={() => closeModal(true)}>
                  Später erinnern
                </button>
              ) : null}
              <button type="button" className="button primary" onClick={() => closeModal(false)}>
                Verstanden
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
