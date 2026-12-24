# EH Roleplay 4.1.0

EH Roleplay ist eine Community-Plattform für Roblox Notruf Hamburg RP mit Discord-Login, Serververzeichnis, Likes, Kommentaren, Live-Ingame-Status und Discord-Bot.

## Neu in Version 4.1.0

- Sternebewertungen wurden durch ein einfaches Like-System ersetzt.
- Bestehende Sternebewertungen werden bei der ersten Migration einmalig als Likes übernommen; die alte Bewertungstabelle wird anschließend entfernt.
- Likes werden pro angemeldetem EH-Konto gespeichert und können entfernt werden.
- Serverkarten, Detailseiten, Top 10 und Monatswertung zeigen Like-Zahlen.
- Website-Upvotes und Discord-`/upvote` erlauben Serverbesitzern jetzt gleichermaßen, den eigenen Eintrag zu unterstützen. Beide Wege verwenden weiterhin denselben Cooldown, wenn das Website-Konto mit Discord verknüpft ist.
- Bei einer neuen Bot-Installation in einem Partner-Discord wird einmalig eine kompakte Discord Components V2-Begrüßung im passendsten beschreibbaren Textkanal veröffentlicht.
- Die Datenschutzseite wurde neu formuliert, enthält keine Formular-Platzhalter und nennt den EH-Support-Discord als Kontaktweg.

## Lokal unter Windows starten

Voraussetzung: Node.js 22 oder neuer.

```powershell
Copy-Item .env.example .env
npm install
npm test
npm start
```

Website: `http://localhost:3000`.

## Railway

Website und Discord-Bot laufen gemeinsam in einem Railway-Service. Lege ein Persistent Volume mit Mount Path `/app/data` an. Die Anwendung verwendet `RAILWAY_VOLUME_MOUNT_PATH` automatisch für SQLite, Sitzungen und Uploads. Verwende bei SQLite zunächst eine Replica. Siehe `RAILWAY-SETUP.md`.

## Discord

- Der Bot benötigt in Partner-Servern mindestens View Channel und Send Messages, um die einmalige Begrüßung in einem passenden Textkanal zu veröffentlichen.
- Die Begrüßung wird als Discord Components V2-Nachricht mit Links zum Serververzeichnis und zum Servereintrag gesendet.
- Partner-Server werden nicht auf normale Chatnachrichten überwacht. Dort werden nur die vorgesehenen Slash-Commands verarbeitet.
- `/upvote` und Website-Upvotes verwenden eine gemeinsame Discord-ID, sofern auf der Website ein verknüpftes Discord-Profil genutzt wird.

## Daten und Migration

Vor dem Update ein externes Backup der SQLite-Datenbank und des Upload-Ordners erstellen. Die Migration übernimmt vorhandene Sternebewertungen einmalig als Likes. Die alte Tabelle `server_ratings` wird danach entfernt. Die Datenbankdatei auf dem Railway-Volume nicht durch eine leere lokale Datenbank ersetzen.

## Datenschutz

Die Datenschutzseite beschreibt die technische Datenverarbeitung und verweist für Anfragen auf den EH-Support-Discord. Sie ersetzt keine rechtliche Prüfung. Insbesondere müssen Verantwortlicher/Impressum und die tatsächlichen Anbieterangaben des Hostings für den produktiven Auftritt korrekt sein.


**Support-Kontakt:** Hinterlege in Railway Variables `SUPPORT_DISCORD_URL` mit einem gültigen Einladungslink zu deinem EH-Support-Discord. Der Link `/support` auf der Datenschutzseite leitet dorthin weiter. Verwende einen echten, gültigen Invite-Link statt des Beispielwerts aus `.env.example`.
