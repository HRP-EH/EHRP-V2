# Update auf EH Roleplay 4.2.0

1. Vor dem Deployment ein Backup von `/app/data/eh-roleplay.sqlite` und `/app/data/uploads/` erstellen.
2. Projektdateien durch Version 4.2.0 ersetzen.
3. `.env`, Railway Variables und das bestehende Railway-Volume `/app/data` unverändert behalten.
4. Deployment starten und die Startlogs auf erfolgreiche Datenbankinitialisierung prüfen.
5. Im Admin-Dashboard unter „Premium-Codes“ einen Testcode generieren.
6. Mit einem Serverbesitzerkonto `/premium` öffnen, einen eigenen Server auswählen und den Code einlösen.
7. Einen der verfügbaren animierten Rahmen auswählen und Serverkarte, Top 10, Profil-Hub und Serverseite prüfen.

## Datenbankänderungen
- Die Migration entfernt absichtlich die alten Tabellen `server_likes`, `server_ratings` und `monthly_server_awards`.
- Diese alten Likes/Sternebewertungen/Monats-Awards werden nicht in Premium oder Upvotes umgewandelt.
- Upvotes, Nutzer, Server, Kommentare, Tickets, Discord-Verknüpfungen und Uploads bleiben erhalten.
- Neue Tabellen `premium_codes` und `server_premium` werden automatisch erstellt.

## Premium-Codes
- Codes werden nur als SHA-256-Hash gespeichert.
- Der Klartextcode wird beim Erstellen einmal angezeigt.
- Dauer: 30, 90, 365 Tage oder unbefristet.
- Ein Code kann nur einmal eingelöst werden und wird einem Server zugeordnet, den der eingeloggte Nutzer selbst besitzt.
- Aktive Premium-Server können Aurora, Schnee, Weihnachten, Gold oder Neon als Rahmen auswählen.

Nach dem Update `/premium` öffnen und im Admin-Dashboard unter „Premium-Codes“ einen Testcode erzeugen. Das bestehende Railway-Volume nicht löschen oder neu anlegen.
