# Update auf EH Roleplay 4.4.0

## Railway-Root-Directory beheben

Der zuvor beobachtete Fehler `directory .../EH-Roleplay-Website-v4.1 does not exist` kommt von einer veralteten Railway-Root-Directory-Einstellung. Wenn `package.json` und `server.js` direkt im GitHub-Repository-Stamm liegen, öffne Railway → Service → Settings → Build → Root Directory und leere den Wert vollständig. Lade den Inhalt dieses Release-Projekts direkt in den Repository-Stamm hoch. Ein Unterordner muss nicht als Root Directory gesetzt werden.

Wenn du die Projektdateien bewusst in einem Unterordner speicherst, muss Root Directory exakt diesem tatsächlich vorhandenen Ordner entsprechen.

## Discord Premium-Rolle

1. Behalte das bestehende `/app/data` Volume und deine Variablen.
2. Aktualisiere `DISCORD_SERVER_BOT_PERMISSIONS` auf `268454912`. Das enthält die bisherige Bot-Berechtigung `19456` plus `MANAGE_ROLES` (`1 << 28`).
3. Optional: `DISCORD_PREMIUM_ROLE_NAME=EH Premium`.
4. Deploye neu.
5. In jedem Partner-Discord muss der Bot erneut autorisiert bzw. mit aktualisierten Berechtigungen hinzugefügt werden.
6. Stelle in den Discord-Rolleneinstellungen sicher, dass die höchste Bot-Rolle oberhalb der neu erstellten `EH Premium`-Rolle bleibt. Der Bot verwaltet nur seine selbst erstellte `EH Premium`-Rolle und vergibt keine anderen Rollen.

Der Bot vergibt die Rolle an das Discord-Konto des Besitzers, das mit dem EH-Profil des verbundenen Servereintrags verknüpft ist. Die Rolle wird während aktivem Premium gehalten und etwa minütlich synchronisiert. Nach Ablauf, Trennung der Discord-Verbindung oder Besitzerwechsel wird sie entfernt. Wenn der Bot aus dem Partner-Discord entfernt wurde oder der Nutzer den Server verlassen hat, kann Discord die Rolle erst entfernen, wenn der Bot wieder Zugriff hat bzw. der Nutzer wieder Mitglied ist.

## Premium-Code Laufzeiten

Im `/premium`-Panel beim Erstellen eine Laufzeit eingeben: `1h`, `3h`, `6h`, `12h`, `1d`, `3d`, `7d`, `10d`, `14d`, `30d`, `60d`, `90d`, `180d`, `365d` oder `perma`. Auch andere Zahlen im Format `Nh` oder `Nd` sind bis maximal 365 Tage möglich. `perma` aktiviert Premium ohne Ablaufdatum.

## Update-Daten

- Vorher ein Backup der SQLite-Datei auf dem Volume anlegen.
- `.env`/Railway Variables nicht durch `.env.example` ersetzen.
- Das existierende `/app/data` Volume nicht löschen.
- Bestehende Premium-Codes und Server-Premium-Zuordnungen werden durch eine additive Migration übernommen.
