# EH Roleplay 4.2.0

EH Roleplay ist eine Community-Plattform für Roblox Notruf Hamburg RP mit Discord-Login, Serververzeichnis, Upvotes, Kommentaren, Live-Ingame-Status, Discord-Bot und Premium-Serverprofilen.

## Neu in Version 4.2.0

- Likes und Sternebewertungen wurden aus der Website entfernt.
- Monats-Awards wurden vollständig entfernt. Die Top-10-Rangliste basiert weiterhin auf Upvotes.
- Neuer Premium Hub unter `/premium`.
- Serverbesitzer können Premium-Codes einlösen und einen animierten Rahmen auswählen: Aurora, Schnee, Weihnachten, Gold oder Neon.
- Premium-Server erhalten einen sichtbaren Premium-Tag und einen animierten Rahmen auf Serverkarten und Serverseiten.
- Admins mit der Berechtigung `manage_premium` können Einmal-Codes für 30, 90, 365 Tage oder unbefristet erstellen und unbenutzte Codes widerrufen.
- Premium-Codes werden nur als SHA-256-Hash gespeichert; der Klartext wird einmalig bei der Erstellung angezeigt.
- Bestehende Nutzer, Server, Upvotes, Kommentare, Support-Tickets, Discord-Integrationen und Railway-Volume-Pfade bleiben erhalten.

## Lokal unter Windows starten

Voraussetzung: Node.js 22 oder neuer.

```powershell
Copy-Item .env.example .env
npm install
npm test
npm start
```

Website: `http://localhost:3000`.

## Premium verwenden

1. Ein Administrator öffnet das Admin-Dashboard und erstellt unter „Premium-Codes“ einen Code.
2. Der Code wird einmalig angezeigt. Sicher kopieren und an den vorgesehenen Serverbesitzer weitergeben.
3. Der Serverbesitzer meldet sich an und öffnet `/premium`.
4. Eigenen Server auswählen, Code eingeben und einlösen.
5. Anschließend den gewünschten Rahmen auswählen.

Premium-Codes können nur einmal eingelöst werden und sind an den EH-Server gebunden, den der einlösende Nutzer selbst besitzt.

## Railway

Website und Discord-Bot laufen gemeinsam in einem Railway-Service. Lege ein Persistent Volume mit Mount Path `/app/data` an. Die Anwendung verwendet `RAILWAY_VOLUME_MOUNT_PATH` automatisch für SQLite, Sitzungen und Uploads. Verwende bei SQLite zunächst eine Replica. Siehe `RAILWAY-SETUP.md`.

## Discord

- Der Bot benötigt in Partner-Servern mindestens View Channel und Send Messages, um die einmalige Begrüßung in einem passenden Textkanal zu veröffentlichen.
- Partner-Server werden nicht auf normale Chatnachrichten überwacht. Dort werden nur die vorgesehenen Slash-Commands verarbeitet.
- `/upvote` und Website-Upvotes verwenden eine gemeinsame Discord-ID, sofern auf der Website ein verknüpftes Discord-Profil genutzt wird.

## Daten und Migration

Vor dem Update ein externes Backup der SQLite-Datenbank und des Upload-Ordners erstellen. Die Migration entfernt die alten Tabellen für Likes/Sternebewertungen und Monats-Awards. Upvotes und Kommentare bleiben erhalten. Die Datenbankdatei auf dem Railway-Volume nicht durch eine leere lokale Datenbank ersetzen.

## Datenschutz

Die Datenschutzseite beschreibt die technische Datenverarbeitung und verweist für Anfragen auf den EH-Support-Discord. Sie ersetzt keine rechtliche Prüfung. Insbesondere müssen Verantwortlicher/Impressum und die tatsächlichen Anbieterangaben des Hostings für den produktiven Auftritt korrekt sein.

**Support-Kontakt:** Hinterlege in Railway Variables `SUPPORT_DISCORD_URL` mit einem gültigen Einladungslink zu deinem EH-Support-Discord.

## Premium-Designs

Der Premium Hub ist unter `/premium` erreichbar. Administratoren mit der Berechtigung `manage_premium` erstellen im Admin-Dashboard einmalige Codes (30, 90, 365 Tage oder unbefristet). Serverbesitzer lösen den Code für einen eigenen Server ein und wählen Aurora, Schnee, Weihnachten, Gold oder Neon. Aktive Premium-Server erhalten ein Premium-Tag, animierte Rahmen auf Karten und Detailseiten sowie einen Platz in der separaten Premium-Auswahl auf der Startseite. Die Top-10-Reihenfolge bleibt ausschließlich Upvote-basiert.


## Premium-Code-Verwaltung

Ab Version 4.3.0 werden Premium-Codes ausschließlich über `/premium` im EH-Support-Discord verwaltet. Website-Administratoren können keine Codes mehr über das Web-Dashboard erstellen oder löschen. Serverbesitzer lösen Codes weiterhin über den Premium Hub ein. Siehe `UPDATE-4.3.0.md` und `SUPPORT-BOT-EINRICHTUNG.md`.
