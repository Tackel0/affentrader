import { useState } from "react";
import { useChartStore } from "@/stores/useChartStore";
import { Modal } from "./ui";

const topics = [
  ["Erste Schritte", "Ein Wertpapier suchen und den Chart lesen",
    "Klicke auf das Symbol in der Chartleiste, zum Beispiel BTCUSDT. Auf dem Handy findest du es unten. Suche nach Name oder Kürzel und achte bei mehreren Treffern auf Börse und Währung.",
    "Wähle neben dem Symbol das Zeitintervall. Bei 15m zeigt jede Kerze 15 Minuten, bei 1D einen Handelstag. Der Körper verbindet Eröffnung und Schluss. Die dünnen Linien reichen bis zum Hoch und Tief."],
  ["Erste Schritte", "Zoomen, verschieben und Kurse ablesen",
    "Drehe das Mausrad über dem Chart oder ziehe auf dem Handy zwei Finger auseinander. Ziehe die Fläche seitlich, um ältere Kurse anzusehen.",
    "Bewege das Fadenkreuz über eine Kerze. OHLC steht für Eröffnung, Hoch, Tief und Schluss. Fehlen diese Werte, aktiviere in Chart settings unter Status line die Option OHLC values."],
  ["Einstellungen", "Chart zurücksetzen mit Reset defaults",
    "Wähle zuerst den gewünschten Chart. Öffne das Zahnrad oder das Menü mit den drei Punkten und dann Chart settings. Drücke unten auf Reset defaults. Die Änderung gilt sofort.",
    "Das setzt unter anderem die Darstellung des aktuellen Farbschemas, die Preisskala und die Statuszeile zurück. Auch die gemeinsamen Trading-Optionen werden zurückgesetzt. Die Sofortausführung für Papierorders ist danach aus.",
    "Symbol, Intervall, Charttyp, Indikatoren und Zeichnungen bleiben erhalten. Die Einstellungen einzelner Indikatoren änderst du separat über deren Zahnrad."],
  ["Einstellungen", "Börsen auswählen und API-Keys verbinden",
    "Öffne die Symbolsuche. Unter Börsen & Priorität kannst du Anbieter ein- oder ausblenden und ihre Reihenfolge festlegen.",
    "Über API-Keys gelangst du zu Alpaca und Twelve Data. Klappe die Anleitung beim jeweiligen Anbieter auf, wenn du noch keinen Schlüssel hast. Welche Kurse verfügbar sind, hängt von deinem Tarif ab."],
  ["Werkzeuge", "Indikatoren und Zeichnungen hinzufügen",
    "Öffne Indicators, suche beispielsweise nach EMA und wähle den gleitenden Durchschnitt aus. Die Linie glättet den Kursverlauf. Die Zahl der berücksichtigten Kerzen legst du in den Indikator-Einstellungen fest.",
    "Wähle in den Zeichenwerkzeugen eine Trendlinie und setze Start- und Endpunkt im Chart. Mit Esc verlässt du das Werkzeug. Über die Objektliste findest du einzelne Zeichnungen wieder."],
  ["Werkzeuge", "Watchlist anlegen und Kursalarm setzen",
    "Öffne die Watchlist über das Listensymbol. Über den Listennamen wechselst du die Liste. Mit + suchst du weitere Werte. Ein Klick auf eine Zeile öffnet den Chart.",
    "Öffne die Glocke für Alarme. Wähle das Symbol, die Bedingung und den Zielkurs. Prüfe vor dem Speichern die Richtung, etwa ob der Kurs die Marke von unten oder oben kreuzen soll."],
  ["Analyse", "Noise Meter und Marktfakten verstehen",
    "Öffne im Terminal die Module und wähle NoiseMeter. Gib ein Symbol ein und wähle den historischen Zeitraum. Unter Marktfakten steht die seltenste Beobachtung des letzten abgeschlossenen Handelstags zuerst.",
    "Mit +1T, +5T oder +21T vergleichst du, was nach früheren Treffern geschah. Der Median ist der mittlere Wert der sortierten Renditen. Kleine Stichproben sind besonders unsicher."],
  ["Analyse", "Replay und Paper Trading ausprobieren",
    "Mit Replay wählst du einen früheren Zeitpunkt im Chart und spielst die nächsten Kerzen nach und nach ab. So kannst du eine Idee prüfen, ohne die folgenden Kurse vorher zu sehen.",
    "Im Trading-Bereich simulierst du Käufe und Verkäufe mit virtuellem Geld. Prüfe vor jeder Papierorder Symbol, Stückzahl und Ordertyp. Ein Limit legt deinen maximalen Kaufpreis oder minimalen Verkaufspreis fest."],
];

export function ChartGuide({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState("");
  const terms = query.toLowerCase().trim().split(/\s+/);
  const hits = topics.filter(topic => terms.every(term => topic.join(" ").toLowerCase().includes(term)));
  return (
    <Modal title="Hilfe & Funktionen" onClose={onClose} className="shortcuts-modal">
      <div className="form-body chart-guide">
        <input type="search" aria-label="Hilfe durchsuchen" placeholder="Suchen, z. B. Reset, Kerzen, Alarm …"
          value={query} onChange={event => setQuery(event.target.value)} />
        {!hits.length && <p role="status">Kein Treffer. Probiere einen kürzeren Suchbegriff.</p>}
        {hits.map(([group, title, ...steps]) => (
          <details key={title} open={hits.length === 1}>
            <summary><small>{group}</small>{title}</summary>
            {steps.map(step => <p key={step}>{step}</p>)}
          </details>
        ))}
      </div>
      <div className="modal-actions">
        <button type="button" className="button" onClick={() => useChartStore.getState().set({ shortcutsOpen: true })}>
          Tastenkürzel &amp; Tricks
        </button>
      </div>
    </Modal>
  );
}
