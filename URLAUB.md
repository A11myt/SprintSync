# Urlaubsvorhaben: Sprint-Auswertung (Verlauf, Burndown, Velocity, Sprint-Bericht)

Branch: `claude/urlaub-20261204` · Zeitraum: 2026-12-04 bis 2026-12-07 · ein Draft-PR am Ende

## Ziel

SprintSync zeigt bisher nur den *aktuellen* Zustand. Was in einem Sprint passiert ist (wer hat wann was geändert,
wie lief der Sprint, wie viel schafft das Team pro Sprint), geht verloren – beim Sprint-Abschluss werden erledigte
Tasks sogar archiviert. Das Vorhaben baut darauf eine kleine Auswertung:

1. ein **Aktivitätsprotokoll** pro Task (Feldänderungen mit Akteur und Zeitpunkt),
2. darauf aufbauend **Burndown** für den aktiven Sprint, **Velocity** über abgeschlossene Sprints
   und einen **Sprint-Bericht**, der beim Abschluss festgehalten wird.

## Warum

- Burndown steht als P2 in `docs/ROADMAP.md`; ohne Verlauf lässt er sich nicht ehrlich berechnen.
- Für kleine Teams ist „Was ist mit diesem Task passiert?“ die häufigste Frage im Alltag.
- Velocity hilft beim Planen des nächsten Sprints (geplante Punkte vs. Durchschnitt).

## Meilensteine

- [x] **M1 – Aktivitätsprotokoll (Datenbasis):** Modell `TaskEvent` + Migration, reine Diff-Logik
      `src/lib/activity.ts` mit Tests, Protokollierung bei Anlegen/Ändern/Archivieren über UI-API, Sprint-Abschluss
      und Obsidian-Sync (Akteur `obsidian-sync`).
- [x] **M2 – Verlauf im Task-Dialog:** `GET /api/tasks/[id]/activity`, Anzeige im `TaskDetailModal` als Zeitleiste
      zusammen mit Kommentaren (reine Formatierung in `activity.ts`, getestet).
- [x] **M3 – Burndown-Berechnung + Chart:** reine Funktion `src/lib/burndown.ts` (Ereignisse rückwärts abspielen →
      verbleibende Story Points pro Tag + Ideallinie; Fallback für Sprints ohne Verlauf), SVG-Chart ohne neue
      Abhängigkeit im Dashboard.
- [x] **M4 – Sprint-Bericht beim Abschluss:** Snapshot (zugesagt, erledigt, nachträglich hinzugefügt/entfernt,
      ins Backlog zurück) wird beim Schließen gespeichert (`SprintReport`), Anzeige auf der Sprints-Seite.
- [x] **M5 – Velocity & Planungshilfe:** Velocity-Übersicht über geschlossene Sprints, beim Planen eines Sprints
      „geplant X SP vs. Ø Y SP der letzten 3 Sprints“.
- [x] **M6 – Doku & Feinschliff:** README, ROADMAP, Obsidian-Hinweise, Aufräumen, PR-Beschreibung.

## Risiken

- **Keine Test-DB auf der Box:** Migrationen und Routen sind nur per Typecheck/Build geprüft. Ein Versuch,
  `embedded-postgres` zu installieren, wurde von der Sandbox abgelehnt. Deshalb steckt alle Logik in reinen,
  getesteten Modulen; die DB-Teile bleiben dünn.
- **Alte Daten ohne Verlauf:** Für Änderungen vor der Migration gibt es keine Ereignisse. Burndown/Bericht nutzen
  dann den aktuellen Stand als Näherung und kennzeichnen das.
- **Datenmenge:** Ein Ereignis pro geändertem Feld. Für kleine Teams unkritisch; Body-Änderungen speichern keinen
  Text (nur „geändert“), damit die Tabelle klein bleibt.
- **Obsidian-Sync** schickt immer komplette Objekte; protokolliert werden nur echte Unterschiede.

## Fragen an Jason

1. **Body-Änderungen:** Annahme: nur „Beschreibung geändert“ protokollieren, ohne alten/neuen Text. Willst du
   einen Diff/alten Text sehen können?
2. **Aufbewahrung:** Annahme: Ereignisse bleiben unbegrenzt. Soll nach X Monaten aufgeräumt werden?
3. **Sync-Akteur:** Annahme: Änderungen aus Obsidian erscheinen als `obsidian-sync`. Passt der Name?
4. **Burndown-Einheit:** Annahme: Story Points; Tasks ohne Schätzung zählen 0 (Anzahl Tasks als Zweitlinie).
   Oder lieber Anzahl Tasks als Hauptgröße?
5. **Velocity-Schwellen:** Annahme: Ø der letzten 3 abgeschlossenen Sprints (erledigte Punkte); Hinweis „mehr als
   üblich“ ab > 120 %, „Luft nach oben“ unter 80 %. Konstanten in `src/lib/velocity.ts`. Passen Fenster/Schwellen?

## Stand

### Lauf 1 (2026-12-04)

- Plan geschrieben.
- **M1 erledigt:** Tabelle `TaskEvent` (Migration `20261204230000_add_task_events`, SQL gegen
  `prisma migrate diff --from-empty` abgeglichen), reine Logik in `src/lib/activity.ts` (+ Tests).
  `createTask`/`updateTask`/`deleteTask` schreiben Task und Ereignisse in einer Transaktion; Akteur kommt aus der
  Session. Sync protokolliert nur echte Unterschiede als `obsidian-sync`. Sprint-Abschluss läuft jetzt
  sequenziell statt `Promise.all` (jede Änderung ist eine eigene Transaktion → Pool nicht fluten).
- **M2 erledigt:** `GET /api/tasks/[id]/activity` (neueste 500 Ereignisse, älteste zuerst), `describeEvent`/
  `groupActivity` in `activity.ts` (eine Speicherung = ein Eintrag, Fenster 60 s, neueste oben), aufklappbarer
  Abschnitt „History“ im `TaskDetailModal` (lädt erst beim Aufklappen). Nicht gerendert/angeschaut: ohne DB lässt
  sich die Seite nicht starten. Der eigene Bearbeiten-Dialog in `SprintsClient` zeigt keinen Verlauf (bewusst klein
  gehalten).
- **M3 erledigt:** `src/lib/burndown.ts` (rückwärts abspielen pro Tagesende in UTC, Scope-Änderungen,
  archivierte/verschobene Tasks, Ideallinie ab Stand Ende Tag 1, Flag `approximate`, wenn der Log jünger ist als
  der Sprint) mit 7 Tests. `getSprintBurndown` in `data.ts` holt auch Tasks, die den Sprint verlassen haben.
  `BurndownChart` (SVG ohne Abhängigkeit, Legende, Tooltip je Tag, `sr-only`-Tabelle) in der Dashboard-Karte
  „Active Sprint“. Angeschaut: Komponente statisch mit Beispieldaten + gebautem CSS gerendert und per Playwright
  fotografiert (abgeschnittenes letztes Datum korrigiert). Das echte Dashboard ist ohne DB nicht geprüft.
- **Stolperstein:** Vitest-Config schließt `.tsx`-Tests aus; zum Rendern einer Komponente reicht ein temporärer
  `.ts`-Test mit `globalThis.React = React` (Next nutzt `jsx: preserve`).
- **M4 erledigt:** Tabelle `SprintReport` (JSONB-Snapshot, Migration `20261204233000_add_sprint_reports`),
  reine Logik `src/lib/sprint-report.ts` (`buildSprintReport`, tolerantes `parseSprintReport`, 5 Tests).
  `PATCH /api/sprints/[id]` speichert den Bericht beim Schließen *vor* dem Verschieben/Archivieren (Fehler beim
  Bericht blockieren das Schließen nicht, werden geloggt). `GET /api/sprints/[id]/report`. Sprints-Seite: geschlossene
  Sprints zeigen Kennzahlen aus dem Bericht (vorher 0/0) und einen Button „Report“ (Kennzahlen, Burndown,
  erledigte/übertragene Tasks). Panel statisch gerendert und per Screenshot angeschaut.
- **Bekannte Lücke:** Wird ein Sprint über den Obsidian-Sync auf `closed` gesetzt, entsteht kein Bericht.
  Sprints, die vor diesem Stand geschlossen wurden, haben ebenfalls keinen (Anzeige wie bisher).
- **Nächster Lauf:** M5 (Velocity aus den gespeicherten Berichten: kleine Balken je Sprint + Ø der letzten 3; im
  „New Sprint“-/Planungsbereich „geplant X pts vs. Ø Y“). Danach M6 (README/ROADMAP, Aufräumen).

### Lauf 2 (2026-12-04)

- `origin/main` hatte nichts Neues; Verify vorab grün (95 Tests).
- **M5 erledigt:** reine Logik `src/lib/velocity.ts` (`computeVelocity`: Berichte nach Sprint-Ende sortiert,
  Ø erledigter Punkte der letzten 3; `planningHint`: geplant vs. Ø mit Stufe over/ok/under/unknown) + 7 Tests.
  `VelocityChart` (SVG ohne Abhängigkeit: Balken zugesagt/erledigt, gestrichelte Ø-Linie, Tooltips, `sr-only`-Tabelle,
  max. 8 Sprints, unter ~560 px seitlich scrollbar). Sprints-Seite: Karte „Velocity“ über der Liste und je
  geplantem/aktivem Sprint die Zeile „Planned X pts · Ø Y pts (last 3 sprints)“ farbig nach Stufe. Beides nur, wenn es
  mindestens einen gespeicherten Bericht gibt und Story Points eingeschaltet sind. Keine neue API nötig: die Berichte
  lädt die Seite seit M4 ohnehin. Statisch gerendert (Desktop 1000 px, Handy 420 px) und per Screenshot angeschaut
  (erste Fassung hatte zu große Schrift → breitere viewBox).
- **Grenzen:** Velocity zählt nur Sprints mit Bericht (also ab M4 geschlossene). Der Hinweis erscheint nicht im
  Backlog beim Zuweisen, nur auf der Sprints-Seite.
- **M6 erledigt:** README (Abschnitt „Sprint-Auswertung“, Sync-Hinweis, Projektstruktur), ROADMAP (Burndown
  erledigt, Folgeideen als P3). Lücke aus M4 geschlossen: Setzt der Obsidian-Sync einen Sprint auf `closed`, wird
  nach der Transaktion ein Bericht gespeichert (Akteur `obsidian-sync`; reine Hilfsfunktion `newlyClosedSprintIds`
  mit Tests; ein vorhandener Bericht wird nicht überschrieben, damit ein alter Vault-Stand keinen leeren Bericht
  erzeugt). Aufgeräumt: `SprintsClient` hatte eine eigene Kopie des Task-Dialogs (ohne History/Kommentare/Tags) –
  ersetzt durch die gemeinsame `TaskDetailModal` (gleiche Props, gleiches Löschverhalten).
  Hinweise für Jason (Migrationen, Test mit echter DB) in `TODO-Jason.md`.
- **Vorhaben inhaltlich fertig.** Offen bleibt nur, was eine echte DB braucht (siehe Risiken/TODO-Jason).
