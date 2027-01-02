import { useMemo, useState } from "react";
import { ArrowRight } from "lucide-react";
import { followThrough, type Horizon, type noiseFacts } from "@/lib/terminal/noiseFacts";
import type { NoiseObservation } from "@/lib/terminal/noiseMeter";
import { fmtPct, fmtPct2, fmtSigned2 } from "./constants";

type Fact = ReturnType<typeof noiseFacts>[number];
const date = (session: string) => session.split("-").reverse().join(".");
const number = (n: number) => n.toLocaleString("de-DE");

function valueText(fact: Fact) {
  switch (fact.unit) {
    case "volume": return fact.value.toFixed(2).replace(".", ",") + "×";
    case "count": return fact.value + " von 10";
    case "range": return fmtPct2(fact.value);
    default: return fmtSigned2(fact.value);
  }
}

function frequencyText(fact: Fact) {
  const count = number(fact.matches.length);
  return `${fact.lower ? "So niedrig oder niedriger" : "So hoch oder höher"} an ${count} von ${number(fact.total)} früheren Handelstagen.`;
}

function headline(fact: Fact, ticker: string) {
  const size = fmtPct2(fact.value);
  const move = fact.value < 0 ? "verlor" : "gewann";
  if (fact.unit === "count") return `${ticker} schloss an ${fact.value} der letzten 10 Handelstage im Plus.`;
  if (fact.unit === "volume") return `Das Handelsvolumen von ${ticker} lag bei ${fmtPct(fact.value * 100)} des 20-Tage-Schnitts.`;
  if (fact.unit === "range") return `Zwischen Tageshoch und Tief von ${ticker} lagen ${size} des Vortagesschlusses.`;
  if (fact.label === "Eröffnungslücke") return `${ticker} eröffnete ${size} ${fact.lower ? "unter" : "über"} dem Vortagesschluss.`;
  if (fact.label === "Von Eröffnung bis Schluss") return `${ticker} ${move} zwischen Eröffnung und Schluss ${size}.`;
  return `${ticker} ${move} in ${fact.window === 1 ? "einer Sitzung" : fact.window + " Handelstagen"} ${size}.`;
}

export function MarketFactPreview({ fact, ticker, session, onOpen }: { fact: Fact; ticker: string; session: string; onOpen: () => void }) {
  return (
    <button type="button" className="noise-fact-preview" onClick={onOpen}>
      <span><strong>{date(session)} · {headline(fact, ticker)}</strong> {frequencyText(fact)}</span>
      <ArrowRight size={17} aria-hidden="true" />
    </button>
  );
}

function FactCard({ days, fact, horizon }: { days: NoiseObservation[]; fact: Fact; horizon: Horizon }) {
  const { cases, wins, median } = followThrough(days, fact.matches, horizon);
  const last = fact.matches.at(-1);
  return (
    <article className="noise-fact">
      <header><h4>{fact.label}</h4><strong>{valueText(fact)}</strong></header>
      <p>{frequencyText(fact)} {last !== undefined && <>Zuletzt am {date(days[last].session)}.</>}</p>
      <div className="noise-fact-track" aria-hidden="true"><span style={{ width: fact.frequency * 100 + "%" }} /></div>
      {cases.length ? (
        <>
          <div className="noise-fact-result">
            <span>Nach {horizon} {horizon === 1 ? "Tag" : "Tagen"} im Plus <b>{wins}/{cases.length} · {fmtPct(100 * wins / cases.length)}</b></span>
            <span>Median <b>{fmtSigned2(median)}</b></span>
          </div>
          <details>
            <summary>{cases.length < 10 ? "Kleine Stichprobe · " : ""}Letzte Treffer mit Folgerendite</summary>
            {cases.slice(-5).reverse().map(c => (
              <div key={c.session}><time dateTime={c.session}>{date(c.session)}</time><b>{fmtSigned2(c.change)}</b></div>
            ))}
          </details>
        </>
      ) : <p>{last === undefined ? "Neuer Extremwert im gewählten Zeitraum." : "Noch keine vollständige Folgeperiode."}</p>}
    </article>
  );
}

export function MarketFacts({ days, facts, ticker }: { days: NoiseObservation[]; facts: Fact[]; ticker: string }) {
  const [horizon, setHorizon] = useState<Horizon>(5);
  const baseline = useMemo(() => followThrough(days, days.map((_, i) => i), horizon), [days, horizon]);
  return (
    <section className="noise-facts" aria-label="Marktfakten">
      <header>
        <h3>{ticker} · Was fiel am {date(days[days.length - 1].session)} auf?</h3>
        <div role="group" aria-label="Folgerendite nach Handelstagen">
          {([1, 5, 21] as const).map(n => (
            <button type="button" key={n} aria-pressed={horizon === n} onClick={() => setHorizon(n)}>+{n}T</button>
          ))}
        </div>
      </header>
      {baseline.cases.length > 0 && (
        <p><strong>Zum Vergleich</strong> · Über alle {number(baseline.cases.length)} vollständigen Zeiträume
          von {horizon === 1 ? "einem Handelstag" : horizon + " Handelstagen"} lagen {fmtPct(100 * baseline.wins / baseline.cases.length)} im Plus.
          Der Median betrug {fmtSigned2(baseline.median)}.</p>
      )}
      <details className="noise-method">
        <summary>Wie werden die Marktfakten berechnet?</summary>
        <p>Seltenste Beobachtung zuerst. Der Balken zeigt die frühere Häufigkeit im gewählten Zeitraum.
        Die Folgerendite zählt ab dem jeweiligen Schlusskurs und nur für vollständige Zeiträume.
        Treffer können sich überschneiden.</p>
      </details>
      <p>Seltenste Beobachtung zuerst · Rückblick, keine Prognose</p>
      <div className="noise-fact-grid">
        {facts.map(fact => <FactCard key={fact.label} days={days} fact={fact} horizon={horizon} />)}
      </div>
    </section>
  );
}
