# EH Roleplay 4.3.0 – Premium-Verwaltung über Discord

- Premium-Codes werden ausschließlich über `/premium` im konfigurierten EH-Support-Discord verwaltet.
- Das ephemere Panel bietet „Code erstellen“, „Code löschen“ und „Aktive Code-Liste“.
- Code-Erstellung akzeptiert 30, 90, 365 Tage oder 0 für unbefristet. Der vollständige Code wird nur unmittelbar nach der Erstellung angezeigt.
- Code-Löschung sperrt einen noch nicht eingelösten Code (Soft-Revoke); bereits eingelöste Codes können nicht über diese Funktion entfernt werden.
- Zugriff ist auf den konfigurierten Support-Discord begrenzt und erfordert Discord-Administratorrechte oder die optionale `DISCORD_PREMIUM_ADMIN_ROLE_ID`.
- Aktionen werden in `premium_code_discord_audit` protokolliert.
- Premium-Code-Erstellung und -Löschung wurden aus dem Website-Admin-Dashboard entfernt. Der Premium Hub bleibt für Besitzer zum Einlösen gültiger Codes und zum Auswählen ihres Server-Rahmens verfügbar.
- Neue optionale Umgebungsvariable: `DISCORD_PREMIUM_ADMIN_ROLE_ID`.
