"use client";
import { useCallback, useEffect, useState } from "react";
import { Clock } from "lucide-react";
import { intervalLabel, parseInterval } from "@/lib/market/intervals";
import { useChartStore } from "@/stores/useChartStore";
import { Modal } from "./ui";

const QUICK_PICKS = ["1m", "5m", "15m", "30m", "1h", "4h", "1D", "1W", "1M"] as const;

export function IntervalQuickModal() {
  const open = useChartStore((s) => s.intervalOpen);
  const seed = useChartStore((s) => s.intervalSeed);
  const submitAt = useChartStore((s) => s.intervalSubmitAt);
  const currentTimeframe = useChartStore((s) => s.timeframe);
  const [raw, setRaw] = useState(seed ?? "");

  const close = useCallback(() => {
    useChartStore.getState().set({
      intervalOpen: false,
      intervalSeed: undefined,
      intervalSubmitAt: undefined,
    });
  }, []);

  const apply = useCallback(
    (value: string) => {
      const parsed = parseInterval(value);
      if (!parsed) return false;
      useChartStore.getState().set({
        timeframe: parsed.id,
        intervalOpen: false,
        intervalSeed: undefined,
        intervalSubmitAt: undefined,
      });
      return true;
    },
    [],
  );

  // Sync buffered opening keystrokes while the chunk loads, then clear seed so edits own the input.
  useEffect(() => {
    if (!open) return;
    if (seed !== undefined) {
      setRaw(seed);
    }
  }, [open, seed]);

  // Replay an early Enter pressed during rapid typing before the dialog mounted.
  useEffect(() => {
    if (!open || submitAt === undefined) return;
    if (Date.now() - submitAt < 2000 && seed?.trim()) {
      apply(seed);
    }
  }, [open, submitAt, seed, apply]);

  if (!open) return null;
  const parsed = parseInterval(raw);

  return (
    <Modal
      title="Zeitraum ändern"
      onClose={close}
      className="small-modal interval-quick-modal"
      initialFocusSelector='input[aria-label="Zeitraum eingeben"]'
    >
      <form
        className="interval-quick-form"
        onSubmit={(event) => {
          event.preventDefault();
          apply(raw);
        }}
      >
        <div className="interval-quick-input-wrap">
          <Clock size={18} aria-hidden="true" />
          <input
            type="text"
            aria-label="Zeitraum eingeben"
            placeholder="z. B. 60, 60m, 1h, 15, 1D, 1W, 45s"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            value={raw}
            onChange={(event) => {
              const next = event.target.value;
              setRaw(next);
              if (useChartStore.getState().intervalSeed !== undefined) {
                useChartStore.getState().set({ intervalSeed: undefined, intervalSubmitAt: undefined });
              }
            }}
          />
          <kbd>↵</kbd>
        </div>
        <div className="interval-quick-preview" role="status" aria-live="polite">
          {raw.trim() ? (
            parsed ? (
              <span className="interval-quick-valid">
                <strong>{parsed.id}</strong> · {intervalLabel(parsed.id)}
              </span>
            ) : (
              <span className="interval-quick-invalid">
                Ungültiger Zeitraum · Beispiele: 5, 15, 60, 60m, 1h, 4h, 1D, 1W, 1M, 45s, 100T
              </span>
            )
          ) : (
            <span className="muted">
              Aktuell: <strong>{currentTimeframe}</strong> · Zahl tippen (z. B. 60 = 1h, 240 = 4h) + Enter
            </span>
          )}
        </div>
        <div className="interval-quick-presets" role="group" aria-label="Schnellauswahl">
          {QUICK_PICKS.map((tf) => (
            <button
              key={tf}
              type="button"
              className={`interval-quick-chip${tf === currentTimeframe ? " active" : ""}`}
              onClick={() => apply(tf)}
            >
              {tf}
            </button>
          ))}
        </div>
      </form>
    </Modal>
  );
}
