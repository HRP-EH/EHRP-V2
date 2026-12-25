# Update 4.1.0

1. Vor dem Update ein Backup der Datei `eh-roleplay.sqlite` und des Ordners `uploads/` erstellen.
2. Neue Projektdateien deployen; die bestehende `.env` und das Railway-Volume `/app/data` behalten.
3. `npm install` ausführen und deployen.
4. Beim ersten Start werden vorhandene Sternebewertungen automatisch in Server-Likes übernommen. Die alte Tabelle wird nach erfolgreicher Übernahme entfernt.
5. Prüfen: Serverkarten zeigen Likes, die Serverseite erlaubt Like/Unlike, `/upvote` und Website-Upvotes funktionieren auch für Serverbesitzer.
6. Einen Test-Discord-Server hinzufügen und prüfen, ob der Bot im Chat/Hauptchat eine einmalige Components V2-Begrüßung sendet.

Es sind keine neuen ENV-Variablen nötig. Die bestehenden Discord- und Railway-Einstellungen bleiben erhalten.

Hinweis: Die einmalige Migration alter Bewertungen ist datenverändernd. Vorher unbedingt ein Backup erstellen.

## Discord-Begrüßung

Der Bot sendet in neuen Partner-Servern einmalig eine Components V2-Begrüßung. Prüfe, dass der Bot im bevorzugten Chat-Kanal `View Channel` und `Send Messages` besitzt. Bereits vorhandene Partner-Server bekommen bei einem normalen Neustart keine erneute Begrüßung.


**Support-Kontakt:** Hinterlege in Railway Variables `SUPPORT_DISCORD_URL` mit einem gültigen Einladungslink zu deinem EH-Support-Discord. Der Link `/support` auf der Datenschutzseite leitet dorthin weiter. Verwende einen echten, gültigen Invite-Link statt des Beispielwerts aus `.env.example`.
