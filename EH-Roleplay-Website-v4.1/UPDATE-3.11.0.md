# Update auf EH Roleplay 3.11.0

1. Stoppe den bisherigen Node-Prozess.
2. Entpacke die neue Version in einen eigenen Ordner.
3. Übernimm deine bestehende `.env`, `data/` und `uploads/`.
4. Führe `npm install` und `npm start` aus.
5. Aktiviere im Discord Developer Portal unter Bot den Privileged Gateway Intent **Message Content Intent** für FAQ-Antworten und vollständige Ticket-Transkripte. Der Bot prüft die Support-Server-Mitgliedschaft für das 12-Stunden-Upvote-Limit über den REST-Endpunkt „Get Guild Member“; dafür muss kein zusätzlicher Guild-Members-Gateway-Intent eingeschaltet werden.
6. In der Website müssen `DISCORD_BOT_TOKEN` und `DISCORD_SUPPORT_GUILD_ID` korrekt gesetzt sein, damit die 12-Stunden-Mitgliedschaftsprüfung und DM-Erinnerungen arbeiten.
7. Nutzer können sich im Profil für „Upvote-Erinnerung per Discord-DM“ anmelden. Discord-DMs müssen zugestellt werden können.
8. Serverbetreiber tragen im Formular die `privateServerId` des Ingame-Servers aus der öffentlichen EH-API ein. Es wird keine Roblox-Privatserver-URL erwartet, sofern sie diese ID nicht enthält.
9. Die Website hat `/top10`; der Bot registriert `/top10` und `/serverstatus` beim Start automatisch. Der Bot zeigt vor Auto-Antworten die Discord-Tippanzeige. Beim Ticketabschluss wird das Transkript zuerst dauerhaft gespeichert und an Logkanal/DM gesendet; erst danach wird der Ticketkanal gelöscht. Wenn die Archivierung fehlschlägt, bleibt der Kanal zur Sicherheit bestehen.

Bestehende SQLite-Daten werden per additiver Migration erweitert. `.env`, `data/` und `uploads/` nicht löschen oder überschreiben.

10. Die Upvote-Erinnerung kann im EH-Profil aktiviert werden. Sie funktioniert nur für Upvotes, die abgegeben wurden, während der Nutzer in seinem EH-Konto angemeldet und Discord verknüpft war. Für anonyme Votes gibt es keine sichere Kontozuordnung, daher kann der Bot dafür keine DM-Erinnerung versenden.
11. Regulär gilt ein Upvote alle 24 Stunden pro Browser-Kennung. Bei angemeldetem EH-Profil und bestätigter Mitgliedschaft im Support-Discord gilt 12 Stunden. Falls Discord nicht erreichbar ist oder die Mitgliedschaft nicht geprüft werden kann, greift sicherheitshalber das 24-Stunden-Limit.
12. Für Live-Status wird im Serverformular die `privateServerId` aus der EH Public Servers API benötigt. Der Status wird serverseitig alle 30 Sekunden aktualisiert; bei API-Ausfall bleibt der letzte bekannte Snapshot verfügbar.
