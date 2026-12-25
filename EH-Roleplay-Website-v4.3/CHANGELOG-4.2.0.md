# EH Roleplay 4.2.0

## Premium statt Likes und Monats-Awards
- Likes und Sternebewertungen wurden aus der öffentlichen Website und den dazugehörigen Bot-Antworten entfernt.
- Monats-Awards und ihre Navigation/Route wurden entfernt.
- Upvotes bleiben als separates Abstimmungssystem erhalten.
- Neuer Premium Hub unter `/premium`.
- Einmalig einlösbare Premium-Codes (30, 90, 365 Tage oder unbefristet).
- Serverbesitzer können den Rahmen ihres eigenen Servers auswählen: Aurora, Schnee, Weihnachten, Gold oder Neon.
- Premium-Tag und animierter Rahmen auf Serverkarten, Top 10, Profil-Hub und Serverseiten.
- Aktive Premium-Server können zusätzlich in der Premium-Community-Auswahl auf der Startseite erscheinen.
- Admins mit der Berechtigung `manage_premium` können Codes generieren und unbenutzte Codes widerrufen.
- Premium-Codes werden nur gehasht gespeichert und einmalig eingelöst.
- Der Support-Bot kann nach der entsprechenden Profilfreigabe Premium-Status und den gewählten Rahmen eines eigenen Servers erklären.

## Datenbankmigration
- Alte Tabellen `server_likes`, `server_ratings` und `monthly_server_awards` werden entfernt.
- Neue Tabellen `premium_codes` und `server_premium` werden automatisch erstellt.
- Upvotes, Nutzer, Server, Kommentare, Tickets und Discord-Verknüpfungen bleiben erhalten.
- Vor dem Update ein Backup der SQLite-Datenbank erstellen. Die entfernten Social-/Award-Daten werden nicht in Premium-Daten umgewandelt.
