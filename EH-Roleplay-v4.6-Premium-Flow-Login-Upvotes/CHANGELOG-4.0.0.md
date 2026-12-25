# EH Roleplay 4.0.0 – Discord Community Integration & Railway

## Discord-Server mit EH-Eintrag verbinden
- Nach dem Eintragen eines EH-Servers wird eine direkte Aktion **Discord-Bot hinzufügen** angezeigt.
- Im Profil können Serverbesitzer ihren Discord-Server verbinden oder trennen.
- Der Besitzer autorisiert `identify guilds`; die Anwendung zeigt nur Server, auf denen er Besitzer oder über `MANAGE_GUILD`/`ADMINISTRATOR` verwaltungsberechtigt ist.
- OAuth-Callback verwendet `state` und PKCE und prüft, dass das verbundene Discord-Konto mit dem EH-Profil übereinstimmt.
- Der Bot-Installationslink wählt den bestätigten Discord-Server vor und fordert keine Administrator-Berechtigung an.
- Eine Discord-Guild-ID kann nur einem EH-Servereintrag zugeordnet werden.
- `GuildCreate`, `GuildDelete`, ein Reconnect-Abgleich und eine manuelle Verbindungsprüfung synchronisieren den Installationsstatus.

## Partner-Discord-Befehle
- Globaler Slash-Command `/upvote` stimmt für den EH-Eintrag ab, der mit dem aufrufenden Discord-Server verbunden ist.
- `/eh-server` zeigt den verbundenen EH-Eintrag sowie Upvotes und optional den Live-Ingame-Status.
- Selbst-Upvotes werden blockiert.
- Für Discord-identifizierte Nutzer gelten 24 Stunden normal bzw. 12 Stunden, wenn Discord die Mitgliedschaft im EH-Support-Server bestätigt.
- Website-Votes von angemeldeten Discord-Profilen und Partner-Discord-Votes teilen dieselbe Discord-ID/Cooldown-Prüfung.
- Der Bot liest keine normalen Nachrichten in Partner-Discords; der Ticket-FAQ-Handler bleibt auf das konfigurierte EH-Support-Guild und offene Ersteller-Tickets begrenzt.

## Railway / persistente Speicherung
- `railway.json` definiert `npm start`, Health-Check `/health` und Restart-Policy.
- `.nvmrc` und `engines` verwenden Node.js 22.
- Bei gesetztem `RAILWAY_VOLUME_MOUNT_PATH` liegen SQLite-Datenbank, Express-Sessions und Uploads auf dem Volume.
- Das Projekt ist für eine Railway-Replica mit SQLite ausgelegt; für mehrere parallele Replicas wäre eine gemeinsame Datenbank wie PostgreSQL erforderlich.

## Konfiguration
- Neue Variable: `DISCORD_GUILD_CONNECT_REDIRECT_URI` (Callback zur Auswahl verwalteter Discord-Server).
- Neue Variable: `DISCORD_SERVER_BOT_PERMISSIONS` (Standard `19456`: View Channel, Send Messages, Embed Links; keine Administratorrechte).
