# EH Roleplay 4.1.0 – Discord- und Website-Einrichtung

## 1. Projekt starten

Voraussetzung ist Node.js 22 oder neuer. Entpacke die ZIP-Datei und öffne ein Terminal im Projektordner.

```bash
npm install
```

Kopiere `.env.example` nach `.env`. Trage mindestens `SESSION_SECRET`, `ADMIN_USERNAME` und `ADMIN_PASSWORD` ein. Der `SESSION_SECRET` muss ein zufälliger, langer Wert sein (mindestens 32 Zeichen). Verwende für den Admin ein starkes, eigenes Passwort.

## 2. Discord-Anwendung erstellen

1. Öffne [Discord Developer Portal](https://discord.com/developers/applications).
2. Erstelle eine neue Application für EH Roleplay.
3. Öffne die OAuth2-Einstellungen und kopiere die **Client ID / Application ID**.
4. Erzeuge bzw. kopiere das **Client Secret**. Dieses Secret bleibt ausschließlich in den Server-Umgebungsvariablen.
5. Füge bei Redirects die exakte Callback-Adresse hinzu:

```text
https://DEINE-DOMAIN/profile/auth/discord/callback
```

Für einen lokalen Test kannst du stattdessen `http://localhost:3000/profile/auth/discord/callback` registrieren.

## 3. Umgebungsvariablen setzen

In `.env` lokal oder in den Environment Variables deines Hosters:

```env
SITE_URL=https://DEINE-DOMAIN
DISCORD_CLIENT_ID=DEINE_DISCORD_CLIENT_ID
DISCORD_CLIENT_SECRET=DEIN_DISCORD_CLIENT_SECRET
DISCORD_REDIRECT_URI=https://DEINE-DOMAIN/profile/auth/discord/callback
```

`DISCORD_REDIRECT_URI` muss Zeichen für Zeichen mit der Adresse übereinstimmen, die du im Discord Developer Portal hinterlegt hast. In Produktion wird HTTPS verlangt.

Die Anwendung fragt immer `identify` an. `identify` liest Discord-ID, Benutzernamen, optional Anzeigenamen und Avatar-Kennung aus. Wenn `DISCORD_BOT_TOKEN` und `DISCORD_SUPPORT_GUILD_ID` konfiguriert sind, fragt sie zusätzlich `guilds.join` an. Dieser Scope wird ausschließlich genutzt, um den Nutzer nach seiner Zustimmung beim Login automatisch zum konfigurierten EH-Support-Server hinzuzufügen. **Der Scope `email` wird nicht angefragt.** Neue Nutzer benötigen deshalb keine E-Mail-Adresse und kein zusätzliches Passwort.

## 4. Support-Server automatisch beitreten lassen

Damit neue Profile nach Zustimmung auf der Discord-Freigabeseite automatisch in deinen Support-Server aufgenommen werden:

1. Öffne im Discord Developer Portal unter **Bot** den Bot derselben Application, deren Client-ID du für OAuth2 verwendest, und kopiere den Bot Token.
2. Füge genau diesen Bot deinem EH-Support-Server hinzu (im Developer Portal unter **Installation** bzw. über den OAuth2-URL-Generator mit Scope `bot`). Für `guilds.join` braucht er **Create Instant Invite / Einladungen erstellen**. Für private Support-Tickets braucht er zusätzlich **Manage Channels, View Channel, Send Messages, Read Message History und Embed Links**. Verwende dafür den Link in `SUPPORT-BOT-EINRICHTUNG.md`; Administrator ist nicht nötig.
3. Aktiviere den Developer-Modus in Discord, klicke mit Rechtsklick auf deinen Support-Server und kopiere die Server-ID.
4. Hinterlege diese beiden Werte als geheime Umgebungsvariablen:

```env
DISCORD_BOT_TOKEN=DEIN_BOT_TOKEN
DISCORD_SUPPORT_GUILD_ID=DEINE_SUPPORT_SERVER_ID
```

Bestehende Nutzer sehen die zusätzliche Discord-Freigabe beim nächsten Login. Die Website verwendet für den Beitritt Discords offizielle `Add Guild Member`-API mit dem vom Nutzer freigegebenen `guilds.join`-OAuth-Token. Der Bot Token bleibt ausschließlich auf dem Server. Wenn die Bot-Konfiguration fehlt oder Discord den Beitritt ablehnt, funktioniert die Website-Anmeldung trotzdem; der Beitritt wird dann als fehlgeschlagen bzw. nicht eingerichtet protokolliert. Nutzer, die ihren EH-Account bereits haben, werden beim nächsten Discord-Login ebenfalls hinzugefügt, sofern der Beitritt noch nicht erfolgreich war.

## 5. Angemeldet bleiben

EH-Mitglieder-Sitzungen und die Browser-Wiedererkennung laufen bis zu 365 Tage und werden bei aktiver Nutzung verlängert. Ein expliziter Logout beendet die Sitzung und entfernt die Browser-Verknüpfung. Admin-Sitzungen sind aus Sicherheitsgründen auf 12 Stunden begrenzt und werden bei Aktivität verlängert.

## 6. Starten / deployen

Lokal:

```bash
npm start
```

Die Website erreichst du dann unter `http://localhost:3000`.

Für Render oder einen ähnlichen Node-Host:

- Build Command: `npm install`
- Start Command: `npm start`
- Node.js: Version 20 oder neuer
- `NODE_ENV=production` setzen
- `SITE_URL` und `DISCORD_REDIRECT_URI` auf die echte HTTPS-Domain setzen
- `SESSION_SECRET`, `ADMIN_PASSWORD`, `DISCORD_CLIENT_SECRET` als geheime Umgebungsvariablen speichern
- Ein dauerhaftes Volume für `data/` und `uploads/` bzw. die bestehende MongoDB-Snapshot-Konfiguration beibehalten

## 7. Bestehende Konten

Vorhandene Nutzer, Server, Kommentare und Admin-Einstellungen werden durch additive SQLite-Migrationen erhalten. Alte Konten können sich über `/profile/legacy-login` mit ihren bisherigen Zugangsdaten anmelden. Anschließend lässt sich Discord im Profil verknüpfen. Neue Registrierungen über E-Mail und Passwort sind deaktiviert.

## 8. Vor dem öffentlichen Start

- Discord-Login mit einem Testkonto durchspielen.
- Server einreichen, Freigabe und Profilverwaltung testen.
- Admin-Login und bestehende Moderationsrechte kontrollieren.
- Backups von `data/` und `uploads/` prüfen.
- Alle Platzhalter in `/legal` (Betreiber, Kontakt, Hosting) ersetzen und die Datenschutzhinweise auf deinen tatsächlichen Betrieb abstimmen.
- Niemals `.env` oder Discord-Secrets in GitHub hochladen. `.gitignore` ist dafür vorbereitet.

Der Quellcode wurde auf JavaScript-Syntax geprüft. Ein echter OAuth-Login kann erst getestet werden, sobald deine Discord-Client-ID, dein Client-Secret und die registrierte Redirect-URL gesetzt sind.


## 9. Support-Tickets und Bot-Online-Status

Der Discord-Bot läuft zusammen mit dem Node.js-Webserver. Für private Ticket-Kanäle muss der Bot neben `CREATE_INSTANT_INVITE` auch `MANAGE_CHANNELS`, `VIEW_CHANNEL`, `SEND_MESSAGES`, `READ_MESSAGE_HISTORY` und `EMBED_LINKS` erhalten. Für automatische FAQ-Antworten muss zusätzlich Message Content Intent aktiviert sein. Die vollständigen Schritte, den aktualisierten Bot-Einladungslink und optionale Rollen-, Kategorie- und Logkanal-Einstellungen findest du in [`SUPPORT-BOT-EINRICHTUNG.md`](SUPPORT-BOT-EINRICHTUNG.md).

## 10. Neue Ticket-Funktionen (3.6.0)

Im Ticket können Supportmitglieder Tickets claimen und wieder freigeben. Nur das aktuell zuständige Teammitglied kann einen Profilzugriff anfragen. Der Ticket-Ersteller entscheidet mit einem Discord-Button; ohne Zustimmung gibt es keine Profilansicht. Eine genehmigte Ansicht ist für 15 Minuten gültig, nur für den anfragenden Supporter sichtbar, rein lesend und widerrufbar. Sie enthält nur EH-Benutzername, Discord-Profilname, EH-Rolle, Erstellungsdatum, Supportbeitrittsstatus und Servereinträge. Passwörter, E-Mail-Adressen, Tokens und eine Anmeldung als Nutzer werden nicht offengelegt. Details stehen in `SUPPORT-BOT-EINRICHTUNG.md`.


## 11. Partner-Discord mit einem EH-Server verbinden (4.0.0)

Zusätzlicher OAuth2-Callback in Discord Developer Portal → OAuth2 → Redirects:

```text
https://DEINE-DOMAIN/profile/discord-guild/callback
```

Unter **Installation** den **Guild Install**-Kontext aktivieren. **Public Bot** muss eingeschaltet sein. Serverbesitzer melden ihren EH-Server an, öffnen anschließend im Erfolgsbildschirm oder Profil **Discord-Bot hinzufügen**, wählen einen Discord-Server aus, auf dem ihr Konto Besitzer oder verwaltungsberechtigt ist, und installieren den Bot. Der Installationslink enthält `bot` und `applications.commands` und fordert `View Channel`, `Send Messages`, `Embed Links` und `Manage Roles` an (keine Administrator-Berechtigung). `Manage Roles` ist für die automatische Premium-Rolle nötig; die höchste Bot-Rolle muss über der `EH Premium`-Rolle stehen.

Nach erfolgreicher Installation können Mitglieder des verbundenen Discord-Servers `/upvote` verwenden. `/eh-server` zeigt den zugeordneten EH-Eintrag. Der Bot verarbeitet in Partner-Servern keine normalen Nachrichten.

Neue Umgebungsvariablen:

```env
DISCORD_GUILD_CONNECT_REDIRECT_URI=https://DEINE-DOMAIN/profile/discord-guild/callback
DISCORD_SERVER_BOT_PERMISSIONS=19456
```

## 12. Railway

Siehe `RAILWAY-SETUP.md`. Ein Persistent Volume mit Mount Path `/app/data` hält SQLite, Sessions und Uploads über Neustarts hinweg. Für das aktuelle SQLite-Setup eine Replica verwenden.


**Support-Kontakt:** Hinterlege in Railway Variables `SUPPORT_DISCORD_URL` mit einem gültigen Einladungslink zu deinem EH-Support-Discord. Der Link `/support` auf der Datenschutzseite leitet dorthin weiter. Verwende einen echten, gültigen Invite-Link statt des Beispielwerts aus `.env.example`.

## Premium-Rolle im EH-Support-Discord (Version 4.5.0)

Premium-Rollen werden nur auf dem EH-Support-Discord vergeben, dessen ID in `DISCORD_SUPPORT_GUILD_ID` steht. Beim Einlösen eines Premium-Codes für einen eigenen EH-Server erhält der mit dem EH-Profil verbundene Discord-Nutzer die Rolle `EH Premium` im Support-Discord. Er muss dazu Mitglied des Support-Servers sein. Wenn alle Premium-Laufzeiten seiner eigenen Server ablaufen oder widerrufen werden, entfernt der Bot die Rolle beim nächsten Abgleich (normalerweise innerhalb einer Minute).

Gib der Bot-Rolle im Support-Discord `MANAGE_ROLES` und positioniere sie oberhalb der Premium-Rolle. Optional kannst du `DISCORD_PREMIUM_ROLE_ID` auf eine bereits vorhandene Rolle im Support-Discord setzen. Andernfalls verwendet oder erstellt der Bot eine Rolle mit dem Namen aus `DISCORD_PREMIUM_ROLE_NAME` (Standard `EH Premium`). Partner-Discords benötigen diese Berechtigung nicht; dort wird keine Premium-Rolle vergeben.
## Premium-Rolle und flexible Code-Laufzeiten (4.4.0)

Die Code-Laufzeit im `/premium`-Erstellungsdialog kann z. B. `1h`, `1d`, `3d`, `7d`, `10d`, `14d`, `30d`, `90d`, `365d` oder `perma` sein. Freie Werte im Format `Nh` und `Nd` sind bis 365 Tage möglich. Wenn ein EH-Server Premium einlöst und mit einem Partner-Discord verbunden ist, weist der Bot dem Discord-Account des Serverbesitzers die Rolle `EH Premium` zu. Nach Ablauf des Premium-Zeitraums wird sie beim nächsten Synchronisierungslauf entfernt (normalerweise innerhalb einer Minute). Der Bot muss dafür `MANAGE_ROLES` besitzen und seine höchste Rolle muss oberhalb von `EH Premium` stehen.
