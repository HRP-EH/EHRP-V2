# EH Roleplay 3.3.0

## Discord Login
- Überarbeitete Login-Karte im bestehenden EH-Farbschema.
- Eingebettetes Discord-Symbol statt Platzhalterzeichen.
- Klarer Hinweis auf Discord-Berechtigungen und den optionalen Support-Server-Beitritt.
- `identify` wird immer verwendet; `guilds.join` nur bei konfiguriertem Bot und Support-Server.

## Support Server
- Serverseitige Integration mit Discord `Add Guild Member` API.
- Neue additive SQLite-Felder für Status, Beitrittszeit und letzten Versuch.
- Fehlgeschlagener Beitritt blockiert den Website-Login nicht.
- Bereits erfolgreich hinzugefügte Nutzer werden nicht bei jedem Login erneut hinzugefügt.

## Sitzungen
- Mitglieder-Sitzungen und Browserkennung: rollierende Laufzeit bis 365 Tage.
- Logout entfernt Session und Browserbindung.
- Admin-Sitzungen: rollierende Laufzeit bis 12 Stunden.

## Admin Dashboard
- Kennzahlen für Server gesamt, freigegebene Server und offene Anträge.
- Bei ausreichenden Rechten Kennzahlen für Profile und Support-Server-Beitritte.
- Schnellnavigation zu den wichtigsten Verwaltungsbereichen.
- Hinweis, falls Bot- und Support-Server-Konfiguration fehlt.

## Daten und Tests
- Bestehende Datenbankeinträge bleiben erhalten; die neuen Felder werden additiv migriert.
- `node --check server.js` erfolgreich.
- CSS-Parserprüfung für beide Stylesheets erfolgreich.
- Laufzeit-/OAuth-Test nicht möglich, da die Projektabhängigkeiten und realen Discord-Zugangsdaten in dieser Umgebung nicht installiert/verfügbar sind.
