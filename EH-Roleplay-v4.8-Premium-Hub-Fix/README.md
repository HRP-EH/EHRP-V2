# EH Roleplay 4.4.0

EH Roleplay ist eine Community-Plattform für Roblox Notruf Hamburg RP mit Discord-Login, Serververzeichnis, Upvotes, Kommentaren, Live-Ingame-Status, Discord-Bot und Premium-Serverprofilen.

## Kernfunktionen

- Likes und Sternebewertungen wurden aus der Website entfernt.
- Monats-Awards wurden vollständig entfernt. Die Top-10-Rangliste basiert weiterhin auf Upvotes.
- Neuer Premium Hub unter `/premium`.
- Serverbesitzer können Premium-Codes einlösen und einen animierten Rahmen auswählen: Aurora, Schnee, Weihnachten, Gold oder Neon.
- Premium-Server erhalten einen sichtbaren Premium-Tag und einen animierten Rahmen auf Serverkarten und Serverseiten.
- Premium-Codes werden ausschließlich von berechtigten Admins mit `/premium` im EH-Support-Discord erstellt und widerrufen. Unterstützt werden Laufzeiten von 1 Stunde bis 365 Tage sowie unbefristet.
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

1. Ein berechtigter Administrator führt im EH-Support-Discord `/premium` aus und erstellt dort einen Code.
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

Der Premium Hub ist unter `/premium` erreichbar. Berechtigte Support-Admins erstellen im Discord-Premium-Panel mit `/premium` einmalige Codes (1 Stunde bis 365 Tage oder unbefristet). Serverbesitzer lösen den Code für einen eigenen Server ein und wählen Aurora, Schnee, Weihnachten, Gold oder Neon. Aktive Premium-Server erhalten ein Premium-Tag, animierte Rahmen auf Karten und Detailseiten sowie einen Platz in der separaten Premium-Auswahl auf der Startseite. Der verknüpfte Discord-Account des Serverbesitzers bekommt die Rolle `EH Premium` ausschließlich im konfigurierten EH-Support-Discord; nach Ablauf aller aktiven Premium-Server wird sie wieder entfernt. Die Top-10-Reihenfolge bleibt ausschließlich Upvote-basiert.


## Premium-Code-Verwaltung

Ab Version 4.3.0 werden Premium-Codes ausschließlich über `/premium` im EH-Support-Discord verwaltet. Website-Administratoren können keine Codes mehr über das Web-Dashboard erstellen oder löschen. Serverbesitzer lösen Codes weiterhin über den Premium Hub ein. Siehe `UPDATE-4.3.0.md` und `SUPPORT-BOT-EINRICHTUNG.md`.

## Version 4.4.0 – Discord Premium-Rolle und flexible Laufzeiten

Premium-Codes akzeptieren `1h`, `3h`, `6h`, `12h`, `1d`, `3d`, `7d`, `10d`, `14d`, `30d`, `60d`, `90d`, `180d`, `365d` und `perma`. Flexible `Nh`-/`Nd`-Laufzeiten bis 365 Tage sind ebenfalls erlaubt. Bei aktivem Premium vergibt der Bot ausschließlich im konfigurierten EH-Support-Discord die Rolle `EH Premium` an den Discord-Account des Serverbesitzers. Die Rolle wird etwa minütlich synchronisiert und bei Ablauf oder Trennung entfernt. Dafür braucht der Bot `MANAGE_ROLES` und seine höchste Rolle muss oberhalb der EH-Premium-Rolle liegen.

## Version 4.4.0 – Premium-Rolle und flexible Laufzeiten

Beim Erstellen eines Premium-Codes über `/premium` im EH-Support-Discord können `1h`, `3h`, `6h`, `12h`, `1d`, `3d`, `7d`, `10d`, `14d`, `30d`, `60d`, `90d`, `180d`, `365d` oder `perma` verwendet werden. Andere Werte im Format `Nh` oder `Nd` sind bis maximal 365 Tage möglich. Die Laufzeit wird sekundengenau gespeichert.

Der Bot erzeugt ausschließlich im EH-Support-Discord bei aktivem Premium eine Rolle `EH Premium` und vergibt diese an den Discord-Account des EH-Serverbesitzers. Die Rolle wird ungefähr jede Minute abgeglichen und nach Ablauf, Verbindungs-Trennung oder Besitzerwechsel entfernt. Dafür braucht der Bot `MANAGE_ROLES`; seine höchste Rolle muss über der automatisch erstellten EH-Premium-Rolle liegen.

## Railway Root Directory

Dieses Release-ZIP ist flach gepackt: `package.json` und `server.js` liegen direkt im ZIP-Stamm. Lade die enthaltenen Projektdateien direkt in den Stamm deines GitHub-Repositorys. In Railway muss Root Directory dann auf `/` (Standard) stehen; entferne den alten Pfad `/EH-Roleplay-Website-v4.1`. Details stehen in `RAILWAY-ROOT-DIRECTORY.md`.


## Version 4.5.0 – Premium-Rolle im Support-Discord

Die automatische `EH Premium`-Rolle wird ab dieser Version ausschließlich im über `DISCORD_SUPPORT_GUILD_ID` konfigurierten EH-Support-Discord vergeben. Mindestens ein aktiver Premium-Server des Discord-verknüpften Besitzers aktiviert die Rolle. Wenn alle Premium-Laufzeiten enden oder widerrufen werden, entfernt der Bot sie automatisch. Der Bot benötigt `MANAGE_ROLES` im Support-Discord und muss in der Rollenliste oberhalb von `EH Premium` stehen. Details: `PREMIUM-ROLLE-SUPPORT-DISCORD.md`.


## Version 4.7.0

Premium-Einlösung läuft jetzt in drei Schritten (Code, Server, Design). Website-Upvotes erfordern eine Anmeldung und verwenden eine geräteübergreifende EH-Kontoidentität. Premium-Serverkarten zeigen intensivere saisonale Animationen; lange Beschreibungen werden nach vier Zeilen gekürzt.


## Version 4.7.0
Premium-Dekorationen animieren jetzt die gesamte Serverkarte (Aurora-Wellen, Schneefall, Weihnachtsmann, Gold- und Neon-Effekte). Die Premium-Eingabebox erscheint verzögert und langsamer.


## Version 4.8.0
Premium-Hub: Dropdown-Layering repariert und Hero-/Code-Karten ohne Überlappung.
