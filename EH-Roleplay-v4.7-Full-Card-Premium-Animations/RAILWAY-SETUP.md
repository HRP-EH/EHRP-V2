# EH Roleplay 4.0.0 – Railway Deployment

Diese Version startet Website und Discord-Bot gemeinsam in **einem Railway-Service**. SQLite, Express-Sessions und Uploads liegen auf demselben persistenten Volume.

## 1. Projekt zu Railway bringen

1. Lege ein privates GitHub-Repository an und lade den Projektordner hoch.
2. Erstelle in Railway ein neues Projekt und deploye den GitHub-Branch als Service.
3. Railway erkennt Node.js/Nixpacks. `railway.json` setzt `npm start` und den Health-Check `/health`.
4. Nutze zunächst **eine Replica**. SQLite ist für diese einzelne Instanz ausgelegt.

## 2. Persistentes Volume anlegen

1. Öffne in Railway deinen Service.
2. Füge ein Volume hinzu.
3. Setze den **Mount Path** exakt auf:

   ```text
   /app/data
   ```

4. Railway stellt zur Laufzeit `RAILWAY_VOLUME_MOUNT_PATH` bereit. Die Anwendung verwendet diesen Pfad automatisch, wenn kein absoluter `DATA_DIR`/`UPLOAD_DIR` gesetzt ist.

Folgende Dateien liegen dadurch persistent auf dem Volume:

- `/app/data/eh-roleplay.sqlite` – EH-Datenbank
- `/app/data/sessions.sqlite` – Website-Sitzungen
- `/app/data/uploads/` – Logos, Banner und Uploads

Setze auf Railway **keine relativen** `DATA_DIR=./data`- oder `UPLOAD_DIR=./uploads`-Overrides. Am einfachsten lässt du beide Variablen in Railway leer.

## 3. Railway-Variablen

Lege diese Variablen unter Service → Variables an:

```env
NODE_ENV=production
SITE_URL=https://DEINE-DOMAIN
SESSION_SECRET=EIN_ZUFAELLIGER_GEHEIMER_WERT_MIT_MINDESTENS_32_ZEICHEN

DISCORD_CLIENT_ID=DEINE_APPLICATION_ID
DISCORD_CLIENT_SECRET=DEIN_CLIENT_SECRET
DISCORD_BOT_TOKEN=DEIN_BOT_TOKEN
DISCORD_REDIRECT_URI=https://DEINE-DOMAIN/profile/auth/discord/callback
DISCORD_GUILD_CONNECT_REDIRECT_URI=https://DEINE-DOMAIN/profile/discord-guild/callback
DISCORD_SERVER_BOT_PERMISSIONS=19456

DISCORD_SUPPORT_GUILD_ID=DEINE_EH_SUPPORT_SERVER_ID
DISCORD_SUPPORT_CATEGORY_ID=OPTIONALE_TICKET_KATEGORIE_ID
DISCORD_SUPPORT_ROLE_ID=DEINE_SUPPORTER_ROLLEN_ID
DISCORD_ENABLE_AUTO_REPLIES=true
DISCORD_PREMIUM_ROLE_NAME=EH Premium
```

`PORT` wird von Railway bereitgestellt und nicht fest eingetragen.

`268454912` fordert View Channel, Send Messages, Embed Links und Manage Roles an – **keine Administrator-Berechtigung**. Manage Roles wird für die automatisch verwaltete Premium-Rolle benötigt. Die Bot-Rolle muss oberhalb der `EH Premium`-Rolle stehen.

## 4. Discord Developer Portal

Unter OAuth2 → Redirects müssen beide Callback-Adressen exakt eingetragen sein:

```text
https://DEINE-DOMAIN/profile/auth/discord/callback
https://DEINE-DOMAIN/profile/discord-guild/callback
```

Im Bot-Tab muss **Public Bot** aktiviert sein, damit Serverbesitzer den Bot installieren können. Der Message Content Intent bleibt für die Support-Tickets/Transkripte erforderlich. Partner-Servernachrichten werden vom FAQ-Handler nicht verarbeitet; der Bot reagiert dort nur auf Slash-Commands.

## 5. Serverbesitzer-Flow

1. Nutzer meldet seinen EH-Server über das EH-Profil an.
2. Nach dem Absenden klickt er auf „Discord-Bot hinzufügen“.
3. Er autorisiert `identify guilds`; die Website zeigt nur Discord-Server an, auf denen sein Konto Besitzer oder Administrator ist.
4. Er wählt den passenden Discord-Server aus und installiert den Bot über den vorausgewählten Discord-Invite.
5. Nach der Installation prüft er die Verbindung auf EH Roleplay.
6. Mitglieder dieses Discord-Servers können `/upvote` ausführen. `/eh-server` zeigt den verknüpften EH-Eintrag.

Der Bot-Installationsdialog hat absichtlich keinen Discord-OAuth-Callback. Die Anwendung erkennt den Beitritt über das Discord-Gateway (`GuildCreate`) und bietet zusätzlich die manuelle Schaltfläche „Verbindung prüfen“.

## 6. Upvote-Regeln

- `/upvote` vergibt den Vote auf den EH-Eintrag, der mit dem aufrufenden Discord-Server verbunden ist.
- Regulärer Cooldown: 24 Stunden.
- Mitglieder des konfigurierten EH-Support-Discords: 12 Stunden.
- Der Cooldown wird anhand der Discord-Nutzer-ID mit Website-Votes geteilt, wenn auf der Website ein verknüpftes Discord-Profil verwendet wird.
- Serverbesitzer dürfen den eigenen Eintrag upvoten; dieselbe Regel gilt auf Website und Discord.
- Anonyme Website-Votes bleiben browser-cookie-basiert und können naturgemäß nicht einem Discord-Command zugeordnet werden.

## 7. Deploy und Daten prüfen

Nach dem Deploy sollte `/health` HTTP 200 mit `{"status":"online"...}` liefern. Im Railway-Deployment-Log erscheint außerdem eine Zeile mit `railwayVolume=true` und dem gewählten Datenpfad.

Die vorhandene `.env` aus dem lokalen Windows-Projekt nicht in GitHub hochladen. Trage Geheimnisse nur in Railway Variables ein. Vor einem größeren Update zusätzlich eine Volume-Sicherung erstellen; ein persistentes Volume ersetzt kein externes Backup.

## 8. Wichtig für Betrieb und Skalierung

- Website und Discord-Bot laufen im selben Node-Prozess. Wenn der Service neu startet, verbindet sich der Bot erneut und SQLite bleibt auf dem Volume erhalten.
- Verwende vorerst genau **eine Replica** für diesen SQLite-Betrieb. Für mehrere parallele App-Instanzen wäre eine gemeinsame Serverdatenbank wie PostgreSQL nötig.
- Railway Volumes werden beim Start eingebunden; die Anwendung legt Datenbank und Upload-Ordner erst zur Laufzeit an.
- Railway Free/Trial/Hobby Limits und Preise können sich ändern; prüfe sie vor dem Deploy in deinem Railway-Projekt.

## 9. Version 4.2 – Premium statt Likes und Monats-Awards

- Likes, Sternebewertungen und Monats-Awards wurden entfernt. Upvotes und Kommentare bleiben bestehen.
- Der Premium Hub ist unter `/premium` erreichbar. Serverbesitzer lösen dort einen einmaligen Code ein und wählen einen animierten Rahmen.
- Premium-Codes liegen gehasht in `premium_codes`; aktive Server-Premium-Zuordnungen liegen in `server_premium`.
- Der Bot kann nach Zustimmung den Premium-Status und den gewählten Rahmen eines eigenen Servers anzeigen.
- Bei der ersten 4.2-Migration werden die alten Social-/Award-Tabellen entfernt. Vor dem Deployment immer ein Backup der SQLite-Datei erstellen.

Die automatische Discord-Components-V2-Begrüßung aus Version 4.1 bleibt erhalten. Bei einer neuen Partner-Server-Installation sendet der Bot einmalig eine Nachricht in einen passenden Textkanal. Kanäle mit Namen wie `chat`, `hauptchat`, `allgemein`, `general` oder `community` werden bevorzugt; andernfalls wird der oberste geeignete Textkanal verwendet. Dafür benötigt der Bot nur `View Channel` und `Send Messages`, keine Administrator-Berechtigung.


**Support-Kontakt:** Hinterlege in Railway Variables `SUPPORT_DISCORD_URL` mit einem gültigen Einladungslink zu deinem EH-Support-Discord. Der Link `/support` auf der Datenschutzseite leitet dorthin weiter. Verwende einen echten, gültigen Invite-Link statt des Beispielwerts aus `.env.example`.

## Railway Root Directory – Fehler beheben

Wenn Railway meldet, dass `EH-Roleplay-Website-v4.1` nicht existiert, ist noch ein alter Root Directory Pfad gespeichert. Wenn `package.json` im Repository-Stamm liegt, leere Railway → Service → Settings → Build → Root Directory vollständig. Wenn du das Projekt in einen Unterordner hochgeladen hast, setze Root Directory exakt auf diesen existierenden Ordner.

## Premium-Rolle im EH-Support-Discord (Version 4.5.0)

Die Rolle `EH Premium` wird **ausschließlich im EH-Support-Discord** vergeben, der über `DISCORD_SUPPORT_GUILD_ID` konfiguriert ist. Hat ein Discord-verknüpfter Besitzer mindestens einen eigenen EH-Server mit aktivem Premium, erhält sein Discord-Konto die Premium-Rolle im Support-Discord. Sobald alle Premium-Laufzeiten dieses Nutzers enden oder widerrufen werden, entfernt der Bot die Rolle. Der Abgleich läuft ungefähr minütlich.

Der Bot benötigt `MANAGE_ROLES` im **Support-Discord**. Die höchste Bot-Rolle muss oberhalb von `EH Premium` stehen. Optional kann eine vorhandene Rolle über `DISCORD_PREMIUM_ROLE_ID` festgelegt werden; andernfalls verwendet/erstellt der Bot `DISCORD_PREMIUM_ROLE_NAME` (Standard `EH Premium`).

Für Partner-Discord-Installationen ist `DISCORD_SERVER_BOT_PERMISSIONS=19456` ausreichend; dort wird keine Premium-Rolle mehr vergeben. Alte, von v4.4 in Partner-Discords vergebene EH-Premium-Rollen versucht der Bot zu entfernen, sofern er in diesen Servern weiterhin Zugriff hat. Weitere Details: `PREMIUM-ROLLE-SUPPORT-DISCORD.md`.
## Premium-Rolle im EH-Support-Discord (Version 4.4.0)

Der Bot legt bei aktivem Premium im verknüpften Partner-Discord eine Rolle mit dem Namen aus `DISCORD_PREMIUM_ROLE_NAME` (Standard `EH Premium`) an und weist sie dem Discord-Account des EH-Serverbesitzers zu. Die Synchronisierung läuft etwa minütlich und entfernt die Rolle nach Ablauf, Trennung oder Besitzerwechsel. Bestehende Partner-Server müssen den Bot erneut autorisieren, damit `MANAGE_ROLES` erteilt wird.

Optionale Variable: `DISCORD_PREMIUM_ROLE_NAME=EH Premium`.

## Veralteter Root Directory Pfad

Wenn Railway meldet, dass `EH-Roleplay-Website-v4.1` nicht existiert, öffne Service → Settings → Build → Root Directory und setze den Wert auf den Standard `/`, sofern `package.json` direkt im GitHub-Repository-Stamm liegt. Railway führt Build- und Startbefehle immer aus dem gewählten Root Directory aus.
