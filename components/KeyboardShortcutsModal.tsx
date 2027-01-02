"use client";
import { SHORTCUT_GROUPS } from "@/lib/chart/workspaceShortcuts";
import { useChartStore } from "@/stores/useChartStore";
import { ChartGuide } from "./ChartGuide";
import { Modal } from "./ui";

export function KeyboardShortcutsModal() {
  const guide = useChartStore(state => state.shortcutsOpen === "guide");
  const close = () => useChartStore.getState().set({ shortcutsOpen: false });
  if (guide) return <ChartGuide onClose={close} />;
  return (
    <Modal title="Tastenkürzel & Power-Tricks" className="shortcuts-modal" onClose={close}>
      <div className="shortcuts-modal-body">
        <button className="button" type="button" onClick={() => useChartStore.getState().set({ shortcutsOpen: "guide" })}>
          Hilfe &amp; Funktionen
        </button>
        <p className="shortcuts-modal-intro">
          TradingView-kompatible Shortcuts für schnelles Charting auf Windows, macOS &amp; Linux.
        </p>
        <div className="shortcuts-grid">
          {SHORTCUT_GROUPS.map((group) => (
            <section key={group.title} className="shortcuts-section">
              <h3>{group.title}</h3>
              <ul className="shortcuts-list">
                {group.items.map((item) => (
                  <li key={`${group.title}-${item.label}`} className="shortcuts-row">
                    <span className="shortcuts-label">
                      <span>{item.label}</span>
                      {item.hint ? <small>{item.hint}</small> : null}
                    </span>
                    <span className="shortcuts-keys">
                      {item.keys.map((key, index) => (
                        <span key={key} className="shortcuts-key-part">
                          {index > 0 ? <span className="shortcuts-plus">+</span> : null}
                          <kbd>{key}</kbd>
                        </span>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </Modal>
  );
}
