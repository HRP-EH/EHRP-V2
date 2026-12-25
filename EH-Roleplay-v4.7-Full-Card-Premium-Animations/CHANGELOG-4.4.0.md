# EH Roleplay 4.4.0

## Premium-Laufzeiten und Discord-Rolle

- Premium-Codes unterstützen 1h, 3h, 6h, 12h, 1d, 3d, 7d, 10d, 14d, 30d, 60d, 90d, 180d, 365d und perma. Freie Laufzeiten im Format `Nh` oder `Nd` sind bis maximal 365 Tage möglich.
- Premium-Laufzeiten werden sekundengenau gespeichert und beim Einlösen auf den vorhandenen Premium-Zeitraum aufaddiert. Bestehende 30/90/365-Tage- und Permanent-Codes werden migriert.
- Bei aktivem Premium erhält der verknüpfte EH-Serverbesitzer im verbundenen Discord eine automatisch erstellte Rolle `EH Premium` (Name konfigurierbar).
- Die Rolle wird ungefähr jede Minute synchronisiert und bei Ablauf, Trennung oder Besitzerwechsel entfernt.
- Automatische Rollenverwaltung benötigt `MANAGE_ROLES`; die Rolle muss unterhalb der höchsten Bot-Rolle liegen.
- Keine Administrator-Berechtigung wird benötigt.

## Railway

- Das Projekt enthält eine Root-Level-Projektstruktur im Release-ZIP, damit Railway `package.json` direkt erkennt.
- In Railway den veralteten Root Directory Wert `/EH-Roleplay-Website-v4.1` löschen, wenn die Dateien im GitHub-Repository-Stamm liegen.
- Bestehendes Volume `/app/data` und bestehende Variables behalten.
