# EH Roleplay 3.11.0

- Top-10-Seite `/top10` und Discord-Slash-Command `/top10`.
- Discord-Slash-Command `/serverstatus`.
- Ticket-Kanäle werden nach erfolgreichem Transkript-Archiv gelöscht; bei Archivfehler bleiben sie zur Sicherheit erhalten.
- Bot zeigt vor Auto-Antworten eine Discord-Tippanzeige.
- Upvote-Limit: 24 Stunden regulär, 12 Stunden für verifizierte Mitglieder des Support-Discords.
- Profileinstellung für freiwillige Discord-DM-Erinnerungen, sobald das nächste Upvote bereit ist.
- Optionaler EH-Ingame-Server-Link über `privateServerId` mit Live-Status, Spielerzahl, Kapazität und Warteschlange aus der offiziellen öffentlichen EH-API.
- Additive SQLite-Migrationen für bestehende Installationen.

- Die 12-Stunden-Regel wird nur angewendet, wenn der Nutzer mit einem EH-Profil angemeldet ist, sein Discord-Konto verknüpft ist und Discord die Mitgliedschaft im Support-Server bestätigen kann; sonst gelten 24 Stunden.
- DM-Erinnerungen können nur für Votes geplant werden, die während einer EH-Anmeldung mit verknüpftem Discord-Konto abgegeben wurden. Anonyme Votes lassen sich keinem Konto sicher zuordnen.
- Der Bot braucht den Message Content Intent für Ticket-FAQ und vollständige Transkripte. Für eine einzelne REST-Abfrage „Get Guild Member“ ist der Guild Members Gateway Intent laut Discord nicht erforderlich.

- Neue Website-Route `/top10` ergänzt; sie zeigt dieselben freigegebenen Server wie der Discord-Befehl.
- Vote-Prüfung und Vote-Eintrag laufen in einer gemeinsamen SQLite-Transaktion, damit schnelle Doppelklicks kein Cooldown-Rennen erzeugen.
