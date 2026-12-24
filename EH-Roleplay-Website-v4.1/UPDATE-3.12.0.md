# Update auf EH Roleplay 3.12.0

1. Server mit `STRG + C` stoppen.
2. Neues ZIP in einen neuen Ordner entpacken.
3. Die bestehende `.env`, `data/` und `uploads/` in den neuen Ordner übernehmen.
4. Im Projektordner `npm install` und danach `npm start` ausführen.

Keine erneute `/ticket-setup`-Ausführung nötig. Bestehende Tickets bleiben in der Datenbank; die neue kompakte Ticket-Oberfläche gilt für neu erstellte Tickets. Bereits vorhandene alte Tickets behalten ihre alten Discord-Nachrichten.
