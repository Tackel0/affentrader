"use client";
import { useCallback, useState } from "react";
import { CheckCircle2, MessageSquarePlus, Send } from "lucide-react";
import { useChartStore } from "@/stores/useChartStore";
import { workspaceProfile } from "@/lib/accountScope";
import { Modal } from "./ui";

type Category = "feature" | "bug" | "praise" | "other";

const CATEGORIES: Array<{ id: Category; label: string }> = [
  { id: "feature", label: "Feature-Wunsch" },
  { id: "bug", label: "Bug melden" },
  { id: "praise", label: "Lob" },
  { id: "other", label: "Sonstiges" },
];

export function FeedbackModal() {
  const open = useChartStore((s) => s.feedbackOpen);
  const symbol = useChartStore((s) => s.symbol);
  const timeframe = useChartStore((s) => s.timeframe);

  const [category, setCategory] = useState<Category>("feature");
  const [message, setMessage] = useState("");
  const [contact, setContact] = useState(() => workspaceProfile() ?? "");
  const [includeContext, setIncludeContext] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  const close = useCallback(() => {
    useChartStore.getState().set({ feedbackOpen: false });
    setSent(false);
    setError("");
  }, []);

  if (!open) return null;

  const viewportLabel =
    typeof window !== "undefined" ? `${window.innerWidth}x${window.innerHeight}` : undefined;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = message.trim();
    if (trimmed.length < 5) {
      setError("Bitte schreib mindestens 5 Zeichen Feedback.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          message: trimmed,
          contact: contact.trim() || undefined,
          context: includeContext
            ? {
                symbol,
                timeframe,
                viewport: viewportLabel,
                path: typeof window !== "undefined" ? window.location.pathname : undefined,
              }
            : undefined,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!response.ok || !data.ok) {
        setError(data.error ?? "Feedback konnte nicht gesendet werden.");
        return;
      }
      setSent(true);
      setMessage("");
      useChartStore
        .getState()
        .toast("Danke für dein Feedback!", "Deine Nachricht wurde erfolgreich übermittelt.", "success");
    } catch {
      setError("Netzwerkfehler beim Senden. Bitte erneut versuchen.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal title="Feedback geben" onClose={close} className="small-modal feedback-modal">
      {sent ? (
        <div className="feedback-sent-state">
          <CheckCircle2 size={32} className="positive" aria-hidden="true" />
          <h3>Danke für dein Feedback!</h3>
          <p className="muted">
            Deine Nachricht ist angekommen und hilft direkt dabei, das Terminal besser zu machen.
          </p>
          <div className="modal-actions">
            <button type="button" className="button" onClick={() => setSent(false)}>
              Weiteres Feedback
            </button>
            <button type="button" className="button primary" onClick={close}>
              Schließen
            </button>
          </div>
        </div>
      ) : (
        <form className="feedback-form" onSubmit={submit}>
          <p className="form-help">
            Bug gefunden, Feature-Idee oder ehrliches Feedback? Funktioniert mit und ohne Account.
          </p>
          <div className="feedback-categories" role="radiogroup" aria-label="Kategorie">
            {CATEGORIES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={category === item.id}
                className={`feedback-cat-chip${category === item.id ? " active" : ""}`}
                onClick={() => setCategory(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <label className="feedback-field">
            <span>Deine Nachricht</span>
            <textarea
              rows={5}
              maxLength={2000}
              required
              placeholder="Was fehlt dir, was hakt oder was gefällt dir besonders?"
              value={message}
              onChange={(event) => {
                setMessage(event.target.value);
                if (error) setError("");
              }}
            />
            <small className="muted feedback-counter">{message.trim().length} / 2000</small>
          </label>
          <label className="feedback-field">
            <span>Kontakt (optional, z. B. E-Mail oder Reddit-Name für Rückfragen)</span>
            <input
              type="text"
              maxLength={160}
              placeholder="Optional"
              value={contact}
              onChange={(event) => setContact(event.target.value)}
            />
          </label>
          <label className="feedback-context-toggle">
            <input
              type="checkbox"
              checked={includeContext}
              onChange={(event) => setIncludeContext(event.target.checked)}
            />
            <span>
              Aktuelle Ansicht mitsenden{" "}
              <small className="muted mono">
                ({symbol} · {timeframe}
                {viewportLabel ? ` · ${viewportLabel}` : ""})
              </small>
            </span>
          </label>
          {error ? (
            <p className="feedback-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="modal-actions">
            <button type="button" className="button" onClick={close}>
              Abbrechen
            </button>
            <button type="submit" className="button primary" disabled={submitting}>
              {submitting ? (
                "Wird gesendet…"
              ) : (
                <>
                  <Send size={14} aria-hidden="true" />
                  <span>Feedback senden</span>
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export function FeedbackTriggerIcon() {
  return <MessageSquarePlus size={16} aria-hidden="true" />;
}
