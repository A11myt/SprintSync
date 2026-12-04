# TODO für Jason

Punkte, die eine Entscheidung oder einen Account brauchen – von Claude nicht selbst erledigt.

- [ ] **Projektname vereinheitlichen:** `package.json` heißt `vaultboard-next`, Repo/README `SprintSync`. Welcher Name gilt?
- [ ] **`.env.example`:** steht in `.gitignore`, wird also nie committet. Gewollt? Sonst entfernen und ein Beispiel (ohne echte Werte) einchecken – die Variablen sind im README dokumentiert.
- [ ] **CI einrichten:** GitHub Actions für `npm run typecheck && npm test && npm run build` (siehe `docs/ROADMAP.md`). Braucht ggf. Actions-Minuten.
- [ ] **Bestehende Sprint-Daten prüfen:** Vor dem Fix blieben offene Tasks beim Sprint-Abschluss am geschlossenen Sprint hängen (Status war `backlog`, `sprintId` aber gesetzt). Ggf. einmalig bereinigen:
      `UPDATE "Task" t SET "sprintId" = NULL FROM "Sprint" s WHERE t."sprintId" = s.id AND s.status = 'closed' AND t.status <> 'done' AND t.archived = false;`
      (Vorher lesen/backupen – Claude hat das nicht ausgeführt.)
- [ ] **Marketing-Entwurf** in `docs/marketing/positioning.md` ansehen: Soll SprintSync überhaupt öffentlich angeboten werden (Open Source / Hosting)? Lizenz und ggf. Preise sind deine Entscheidung.
