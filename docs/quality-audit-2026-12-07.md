# Affentrader · Qualitätsprüfung vom 7. Dezember 2026

## Bestätigte und behobene Fehler

| Bereich | Reproduktion und Auswirkung | Korrektur |
| --- | --- | --- |
| Watchlist-Kurve | Startete die erste Kursabfrage wenige Millisekunden nach dem Intervalltimer, konnte der erste Minutentakt ausfallen. | Regelmäßige Aktualisierung und Drosselung nach Rückkehr in den Tab laufen getrennt. Gleichzeitig bleibt nur eine Abfrage aktiv. |
| Watchlist-Kurve für Yahoo-Symbole | Beim Umschalten der Dividendenanpassung konnte die Kurve bis zur nächsten Abfrage Daten der bisherigen Einstellung zeigen. | Die Einstellung löst bei Yahoo-Symbolen eine neue Abfrage aus. |
| Trade-Setups | Im Universum **Watchlist** blieben nach einem Listenwechsel oder einer Änderung der enthaltenen Aktien Ergebnisse der alten Auswahl stehen. Eine laufende Abfrage konnte sie verspätet einblenden. | Der Scanner verwirft die alte Abfrage und startet mit dem aktuellen Universum bei Seite eins. |
| Optionsflow | Einen Verfall auswählen und für denselben Ticker auf **Laden** klicken setzte den Filter auf **Nahe Verfälle** zurück. | Derselbe Ticker wird mit dem gewählten Verfall neu abgefragt. Ein neuer Ticker startet bei **Nahe Verfälle**. |
| Terminal-Befehlszeile | Screenreader konnten den aufgeklappten Zustand und den mit den Pfeiltasten markierten Vorschlag nicht zuverlässig auslesen. | Die Befehlszeile ist als Combobox mit verknüpfter Vorschlagsliste und aktiver Option ausgezeichnet. |
| Terminal-Befehlszeile | Auf schmalen Displays konnte die Pfeiltastennavigation einen Vorschlag unterhalb des sichtbaren Listenausschnitts markieren. | Die Vorschlagsliste scrollt beim Wechsel zur markierten Zeile. |
| Chart-Werkzeugleiste | Der Button zum Speichern des Layouts konnte in der kompakten Darstellung ohne zugänglichen Namen erscheinen. | Der Button hat einen Namen, der auch bei ausgeblendetem Text verfügbar bleibt. |
| Sprachsteuerung | Zugängliche Namen wichen unter anderem bei **Chartintervall**, **Optionsflow**, **AI Analyse**, **Patterns**, den Terminal-Kurzbefehlen und **Laden** von den sichtbaren Beschriftungen ab. | Die sichtbaren Bezeichnungen sind Teil der zugänglichen Namen. |
| Fundamentals | Der grafische Konsensbalken hatte einen ungültigen zugänglichen Namen. Die Anzahl für Buy, Hold und Sell stand bereits im Text daneben. | Der dekorative Balken ist für assistive Technik ausgeblendet. |
| Fundamentals | Breite Tabellen für Analystenaktionen und Insider-Meldungen konnten in geteilten Ansichten für Tastaturnutzer schwer erreichbar sein. | Die scrollbar angelegten Bereiche haben einen eigenen Tastaturfokus und einen zugänglichen Namen. |
| Helles Terminal | Die aktive Pane-Kennung, aktive Filter in News, Kalender und OSINT sowie aktive Heatmap-Schaltflächen unterschritten den geforderten Textkontrast. | Pane-Kennung und Heatmap-Schaltflächen verwenden die Vordergrundfarbe des Themes. Aktive Filter verwenden eine hellere Hintergrundtönung. |
| Trade-Setups | Beim Zustandswechsel zu **Scan stoppen** konnte die Hintergrundanimation kurzzeitig eine kontrastarme Darstellung erzeugen. | Die Scan-Schaltfläche wechselt direkt zwischen ihren Zuständen. |
| Fehlerseiten | Die orangefarbene Hauptaktion der 404-Seite war im dunklen Theme mit weißem Text schwer lesbar. | Fehlerseiten verwenden eine zum Theme passende Textfarbe für die Hauptaktion. |

## Prüfbereich

Die Prüfung umfasste den Workspace und den separaten Terminalbereich, die Research-Module, Watchlist und Chart, Paper Trading und Replay, Pine, Konto und Synchronisierung, PWA und Offline-Navigation sowie die serverseitige Testsuite. Der Browserlauf verwendete Chromium mit Desktop-, Telefon- und Tablet-Ansichten. Festgelegte Testdaten deckten Abläufe ab, die von externen Marktdaten abhängen. Live-Anmeldungen bei Google, echte Marktorders und Tests auf einem physischen Android-Gerät liegen außerhalb dieses Prüfprotokolls.

## Prüfergebnisse

- 2.957 Vitest-Tests in 302 Dateien bestanden. Die neuen Regressionstests decken den Aktualisierungstakt und die Dividendenanpassung der Watchlist-Kurve, den Watchlist-Wechsel im Scanner und den Verfall in Optionsflow ab.
- Produktionsbuild einschließlich TypeScript und Headless-Chrome-End-to-End-Test bestanden. Biome meldete 94 Warnungen und keine Fehler.
- Alle 98 Szenarien des Viewport-Checks bestanden. Die Hauptgrößen waren 360 × 800, 390 × 844, 768 × 1.024 und 1.440 × 900. Tablet- und Querformatprüfungen liefen zusätzlich. In den geprüften Ansichten trat kein horizontaler Überlauf der Seite auf.
- In 44 Chromium-Ansichten im hellen Desktop- und dunklen Smartphone-Theme fand axe in den geprüften Regeln für WCAG 2.0 und 2.1 der Stufen A und AA keine Verstöße. Die Tastaturprüfung bestätigte außerdem, dass der markierte Terminal-Vorschlag in der scrollbaren Liste sichtbar bleibt.
- Die Watchlist-Kurve wurde in Chromium auf Desktop und Smartphone mit Testkursen geprüft. Beim Wechsel des Hauptchart-Intervalls blieb der dargestellte 24-Stunden-Verlauf stabil.
- Die veröffentlichte Android-APK bestand die Signaturprüfung mit APK Signature Scheme v2 und v3. Azure lieferte HTTP 200 für den Gesundheitscheck, die News-API und die Android-App-Links.
