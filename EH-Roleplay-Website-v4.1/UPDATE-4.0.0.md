# Update auf EH Roleplay 4.1.0

## Lokal auf Windows
1. Beende die bisherige Website mit `STRG + C`.
2. Entpacke die neue Version in einen neuen Ordner.
3. Übernimm deine bisherige `.env`, `data/` und `uploads/` in den neuen Ordner. Niemals eine vorhandene Datenbank durch eine leere Vorlage ersetzen.
4. Öffne PowerShell im neuen Projektordner und führe aus:

   ```powershell
   npm install
   npm test
   npm start
   ```

5. Führe die Discord-Anbindung für jeden bereits eingetragenen Server im Profil einmal durch.

## Discord Developer Portal

1. Aktiviere unter **Installation** den **Guild Install**-Kontext.
2. Unter **OAuth2 → Redirects** ergänze zusätzlich:

   ```text
   https://DEINE-DOMAIN/profile/discord-guild/callback
   ```
3. Unter **Installation** bzw. im Bot-Installationslink müssen die Scopes `bot` und `applications.commands` verfügbar sein.
4. Aktiviere **Public Bot**, damit andere Community-Server den Bot installieren können.
5. Der Installationslink fordert nur `View Channel`, `Send Messages` und `Embed Links` an. Administrator ist nicht erforderlich.

## Neue Umgebungsvariable

```env
DISCORD_GUILD_CONNECT_REDIRECT_URI=https://DEINE-DOMAIN/profile/discord-guild/callback
DISCORD_SERVER_BOT_PERMISSIONS=19456
```

Die Callback-URL muss exakt mit der Adresse im Developer Portal übereinstimmen. `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` und `DISCORD_BOT_TOKEN` bleiben serverseitige Geheimnisse.

## Partner-Discord verbinden

- Nutzer muss per Discord in EH Roleplay angemeldet sein.
- Das Discord-Konto muss dem EH-Profil zugeordnet sein.
- Der Nutzer muss Besitzer oder über `Manage Server`/`Administrator` verwaltungsberechtigt sein.
- Nach dem Verbinden wird der Bot in den ausgewählten Server installiert.
- Mitglieder können dort `/upvote` verwenden. `/eh-server` zeigt die Verknüpfung.

## Railway

Die vollständige Railway-Anleitung steht in `RAILWAY-SETUP.md`. Kurzfassung:

1. Code in ein privates GitHub-Repository laden und als Railway-Service deployen.
2. Ein Persistent Volume mit Mount Path `/app/data` an den Service hängen.
3. Railway setzt `RAILWAY_VOLUME_MOUNT_PATH`; die Anwendung verwendet das Volume automatisch für `eh-roleplay.sqlite`, `sessions.sqlite` und `uploads/`.
4. Discord- und Admin-Geheimnisse ausschließlich in Railway → Variables eintragen.
5. Zunächst genau eine Replica verwenden, da die Anwendung SQLite nutzt.
6. Nach dem Deploy `/health` auf HTTP 200 prüfen und in den Logs `railwayVolume=true` kontrollieren.

Hinweis: Ein Persistent Volume schützt vor Datenverlust durch normale Service-Neustarts/Deployments, ersetzt aber kein externes Backup. Railway-Kosten und Volume-Limits hängen vom aktuellen Tarif ab.
