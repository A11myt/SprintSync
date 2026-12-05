# TODO für Jason

Punkte, die eine Entscheidung oder einen Account brauchen – von Claude nicht selbst erledigt.

- [ ] **Projektname vereinheitlichen:** `package.json` heißt `vaultboard-next`, Repo/README `SprintSync`. Welcher Name gilt?
- [ ] **`.env.example`:** steht in `.gitignore`, wird also nie committet. Gewollt? Sonst entfernen und ein Beispiel (ohne echte Werte) einchecken – die Variablen sind im README dokumentiert.
- [ ] **CI einrichten:** GitHub Actions für `npm run typecheck && npm test && npm run build` (siehe `docs/ROADMAP.md`). Braucht ggf. Actions-Minuten.
- [ ] **Bestehende Sprint-Daten prüfen:** Vor dem Fix blieben offene Tasks beim Sprint-Abschluss am geschlossenen Sprint hängen (Status war `backlog`, `sprintId` aber gesetzt). Ggf. einmalig bereinigen:
      `UPDATE "Task" t SET "sprintId" = NULL FROM "Sprint" s WHERE t."sprintId" = s.id AND s.status = 'closed' AND t.status <> 'done' AND t.archived = false;`
      (Vorher lesen/backupen – Claude hat das nicht ausgeführt.)
- [ ] **Marketing-Entwurf** in `docs/marketing/positioning.md` ansehen: Soll SprintSync überhaupt öffentlich angeboten werden (Open Source / Hosting)? Lizenz und ggf. Preise sind deine Entscheidung.
- [ ] **Obsidian-Plugin gegen die strengere Sync-Validierung prüfen:** `/api/sync` lehnt jetzt ungültige Werte mit 400 ab (statt sie zu speichern), z. B. `due` außerhalb von `YYYY-MM-DD`, unbekannte Status/Prioritäten, Kommazahlen als `estimate` oder Tasks mit unbekannter Epic-/Sprint-ID. Bitte einmal mit deinem echten Vault syncen; falls dein Vault andere Datumsformate nutzt, sag Bescheid, dann wird die Validierung gelockert oder das Plugin angepasst.
- [ ] **Bestehende Daten mit ungültigen Werten:** Alte Tasks mit z. B. freiem Status-Text werden weiter angezeigt, aber beim nächsten Speichern im UI auf gültige Werte gezwungen. Prüfen: `SELECT status, priority, count(*) FROM "Task" GROUP BY 1,2;`
- [ ] **Login-Sperre einschätzen:** Nach 10 falschen Passwörtern ist ein Username 15 Minuten gesperrt (auch für den echten Nutzer, Meldung ist die normale „falsche Zugangsdaten“). Passen die Werte? Hinter einem Reverse-Proxy (Caddy) wäre zusätzlich ein Limit pro IP möglich – dafür müsste feststehen, dass `X-Forwarded-For` vom Proxy gesetzt wird.
- [ ] **Urlaubs-PR „Sprint-Auswertung“ (#5) mit echter DB prüfen:** Zwei neue Migrationen (`TaskEvent`, `SprintReport`) → vor dem Deploy `npm run db:migrate`. Kurz durchklicken: Task ändern → „History“ im Task-Dialog; Dashboard-Burndown des aktiven Sprints; Sprint schließen → „Report“ auf der Sprints-Seite; nach dem ersten Bericht erscheinen Velocity-Karte und „Planned X pts · Ø Y pts“. Claude konnte das nur per Typecheck/Build/Unit-Tests und statischen Screenshots prüfen.
- [ ] **Velocity-Schwellen/Annahmen** (Ø der letzten 3 Sprints, orange ab > 120 %) und die übrigen Fragen in `URLAUB.md` → „Fragen an Jason“ beantworten.
