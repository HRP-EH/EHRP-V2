# EH Roleplay 3.14.0

## Support-Bot: kontextbezogene Rückfragen
- Der Bot merkt sich innerhalb eines offenen Tickets die zuletzt beantwortete EH-Support-Absicht.
- Kurze Rückfragen wie „okay und wie?“, „und wo?“ oder „wie genau?“ werden passend zum vorherigen Thema beantwortet.
- Nach einem Bot-Neustart wird der Kontext bei Bedarf aus den letzten Ticketnachrichten rekonstruiert (maximal 20 Minuten rückwirkend).
- Kontextuelle Schritt-für-Schritt-Antworten für Appy-Team-Bewerbungen, Servereinträge/-bearbeitung, Kommentare, Bewertungen, Upvotes, Ingame-Serverauswahl, Login, Erinnerungen, Top 10 und Partnerschaften.
- Unbekannte oder nicht passende Rückfragen bleiben weiterhin unbeantwortet.
- Der harte Filter bleibt bestehen: nur Nachrichten des Ticket-Erstellers in dessen offenem Ticket; keine Staff-, Bot-, Webhook- oder öffentlichen Nachrichten.

## Kommentare: Discord-Identität und neue Eingabebox
- Kommentare zeigen jetzt den Discord-Anzeigenamen, den Discord-Handle und das zugehörige Profilbild.
- Für Discord-Konten ohne eigenes Avatarbild wird das passende Discord-Standardavatar verwendet.
- Legacy-Konten ohne Discord-Verknüpfung erhalten weiterhin einen Initialen-Fallback.
- Das Kommentarfeld hat ein ruhigeres, klareres Layout mit besserer Beschriftung, Fokuszustand und responsivem Button.

## Kompatibilität
- Keine neue Umgebungsvariable.
- Keine Datenbankmigration nötig; die bestehenden Discord-Profilfelder werden genutzt.
- Die Kommentaransicht fällt für alte Konten ohne Discord-Profilinformationen auf den EH-Benutzernamen zurück.
