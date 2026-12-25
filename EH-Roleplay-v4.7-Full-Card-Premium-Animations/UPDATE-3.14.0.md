# Update auf EH Roleplay 3.14.0

1. Server mit `STRG + C` beenden.
2. Neue Projektdateien entpacken.
3. Aus der bisherigen Installation `.env`, `data/` und `uploads/` übernehmen.
4. Im Projektordner `npm install` und anschließend `npm start` ausführen.

Es ist keine neue Umgebungsvariable und keine Datenbankmigration erforderlich.

## Was sich ändert
- Der Support-Bot beantwortet kurze Rückfragen anhand des zuletzt erkannten EH-Support-Themas (z. B. „okay und wie?“ nach einer Appy-Antwort).
- Bei einem Bot-Neustart kann der Gesprächskontext aus den jüngsten Nachrichten im Ticket rekonstruiert werden.
- Unbekannte Fragen bleiben still.
- Kommentare zeigen Discord-Anzeigename, Handle und Avatar, sofern das Konto mit Discord verbunden ist.
- Kommentar-Eingabefeld und Kommentar-Karten wurden neu gestaltet.

## Test
Nach `npm install` kann `npm test` ausgeführt werden, um die Follow-up-Logik zu testen.
