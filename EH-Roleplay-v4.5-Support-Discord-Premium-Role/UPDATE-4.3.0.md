# Update auf EH Roleplay 4.3.0

## Premium-Codes nur noch über Discord verwalten

1. Aktualisiere das Projekt auf Version 4.3.0.
2. Behalte deine bestehende `.env`, Railway Variables und das persistente Volume unter `/app/data`.
3. Optional kannst du `DISCORD_PREMIUM_ADMIN_ROLE_ID` setzen. Trage dort die Rollen-ID deiner Premium-Administratoren im EH-Support-Discord ein. Mitglieder mit nativer Discord-Berechtigung **Administrator** benötigen diese Variable nicht.
4. Deploye die Anwendung neu. Beim Start wird die Audit-Tabelle für Premium-Code-Aktionen automatisch erstellt.
5. Führe im EH-Support-Discord `/premium` aus. Das Panel ist ephemer und nur für berechtigte Administratoren nutzbar.

## Funktionen

- **Code erstellen:** Laufzeit 30, 90, 365 Tage oder 0 für unbefristet. Der neue Klartext-Code wird nur einmal privat angezeigt.
- **Code löschen:** Wähle einen noch nicht eingelösten Code aus. Er wird unwiderruflich für neue Einlösungen gesperrt. Bereits eingelöste Codes werden nicht gelöscht.
- **Aktive Code-Liste:** Zeigt unbenutzte Codes maskiert mit Endung, Laufzeit und Erstellungsdatum. Vollständige bestehende Codes können aus Sicherheitsgründen nicht erneut angezeigt werden.

Die Code-Verwaltung im Website-Admin-Dashboard und die zugehörigen Web-POST-Endpunkte sind entfernt. Der Website-Premium-Hub bleibt für das Einlösen eines Codes durch den jeweiligen Serverbesitzer und für die Rahmenauswahl bestehen.

## Sicherheit

- `/premium` wird als Guild-Command nur im durch `DISCORD_SUPPORT_GUILD_ID` konfigurierten Support-Server registriert.
- Jede Interaktion prüft erneut Support-Guild und Admin-Berechtigung.
- Die Option `DISCORD_PREMIUM_ADMIN_ROLE_ID` erlaubt einer ausdrücklich konfigurierten Discord-Rolle die Verwaltung; andernfalls ist die native Administrator-Berechtigung erforderlich.
- Codes werden nur als SHA-256-Hash gespeichert. Der Klartext erscheint nur bei der Erstellung in einer ephemeren Antwort.
- „Löschen“ setzt `revoked_at`; Datensätze bleiben für Nachvollziehbarkeit und Prüfung erhalten.
