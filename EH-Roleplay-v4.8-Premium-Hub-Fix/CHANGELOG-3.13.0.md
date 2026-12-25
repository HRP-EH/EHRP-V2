# EH Roleplay 3.13.0

## Live Ingame-Serverauswahl
- Server eintragen und bearbeiten bietet eine durchsuchbare Auswahl aktiver Emergency-Hamburg-Server aus der öffentlichen EH-API.
- Die Auswahl zeigt Servername, Besitzer, Live-Spielerzahl, Kapazität, Warteschlange und Voll-Status.
- Gespeichert wird die eindeutige `privateServerId`; neu ausgewählte IDs werden serverseitig gegen die API-Liste geprüft.
- Der API-Endpunkt `/api/eh-game-servers` liefert ausschließlich die für die Auswahl benötigten öffentlichen Felder.

## Discord-Website-Statuspanel
- Neuer Slash-Command `/status panel` mit optionaler Kanal-Auswahl.
- Das Panel zeigt Website-Erreichbarkeit, Antwortzeit, freigegebene Server und offene Support-Tickets.
- Die bestehende Panel-Nachricht wird etwa jede Minute automatisch aktualisiert.
- Neuer interner Health-Endpunkt `/health` prüft HTTP-App und SQLite-Verbindung.

## Support-Bot
- FAQ auf 81 gezielte Themen zu Ingame-Auswahl, EH-API, Warteschlangen, Upvote-Erinnerungen, Top 10, Kommentare, Bewertungen, Partnerschaften, Login und Website-Status erweitert. Zu breite Muster wurden geschärft; unbekannte oder mehrdeutige Nachrichten bleiben unbeantwortet.
- Unbekannte oder nicht eindeutig zuordenbare Nachrichten bleiben unbeantwortet.
- Anhänge ohne Text lösen keine generische Bot-Antwort aus.
- Antworten bleiben auf den Ticket-Ersteller in offenen Tickets des konfigurierten Support-Servers begrenzt; Staff, andere Kanäle, Bots und Webhooks werden ignoriert.
