# EH Roleplay – Discord Support-Bot einrichten (4.0.0)

## 1. Bot-Berechtigungen

Der Bot benötigt für private Ticket-Kanäle:

- `CREATE_INSTANT_INVITE` – für den bisherigen automatischen Support-Server-Beitritt
- `MANAGE_CHANNELS` – private Ticket-Kanäle erstellen und deren Rechte setzen
- `VIEW_CHANNEL`
- `SEND_MESSAGES`
- `READ_MESSAGE_HISTORY`
- `EMBED_LINKS`
- `USE_APPLICATION_COMMANDS`

Lege zusätzlich eine Discord-Rolle für dein Support-Team an und trage deren ID als `DISCORD_SUPPORT_ROLE_ID` ein. Diese Rolle erhält Sicht- und Schreibrechte in privaten Tickets. **Ohne diese Rolle kann dein Team die privaten Tickets nicht sehen.** Der Bot braucht **keine Administrator-Berechtigung**.

Du kannst die Berechtigungen mit diesem Link aktualisieren (Application-ID ist bereits eingetragen):

`https://discord.com/oauth2/authorize?client_id=1573787842000330832&permissions=2147568657&integration_type=0&scope=bot%20applications.commands`

Wähle deinen Supportserver aus und bestätige. Administrator bleibt ausgeschaltet.

## 2. Bot-Token und Server-ID

1. Discord Developer Portal → deine EH-Roleplay-Application → **Bot** → Token zurücksetzen/kopieren. Den Token niemals in Screenshots oder Chats teilen.
2. In Discord den Entwicklermodus einschalten, Rechtsklick auf den Support-Server → **Server-ID kopieren**.
3. Der Bot muss Mitglied genau dieses Support-Servers sein.

## 3. `.env` ergänzen

```env
DISCORD_CLIENT_ID=1573787842000330832
DISCORD_CLIENT_SECRET=DEIN_OAUTH_CLIENT_SECRET
DISCORD_REDIRECT_URI=https://DEINE-DOMAIN/profile/auth/discord/callback

DISCORD_BOT_TOKEN=DEIN_BOT_TOKEN
DISCORD_SUPPORT_GUILD_ID=DEINE_SUPPORT_SERVER_ID

# Optional: Tickets werden in dieser Kategorie angelegt
DISCORD_SUPPORT_CATEGORY_ID=

# Pflicht: Diese Rolle sieht neue Tickets und wird bei Eröffnung erwähnt
DISCORD_SUPPORT_ROLE_ID=DEINE_SUPPORT_TEAM_ROLLEN_ID

# Optionaler Fallback-Logkanal. Empfohlen: Logkanal direkt mit /ticket-setup auswählen.
DISCORD_TICKET_LOG_CHANNEL_ID=

# Erst nach Aktivierung von Message Content Intent einschalten
DISCORD_ENABLE_AUTO_REPLIES=false
```

Die Kategorie-ID ist optional. Die Support-Rolle ist erforderlich, damit Supportmitarbeiter private Tickets sehen und claimen können. Den Ticket-Logkanal wählst du beim Setup direkt im Slash-Befehl aus; der Wert wird in SQLite gespeichert. `DISCORD_TICKET_LOG_CHANNEL_ID` bleibt nur ein Fallback für ältere Setups.

## 4. Message Content Intent und Auto-Antworten

Der **Message Content Intent ist für vollständige Ticket-Transkripte erforderlich** und wird deshalb vom Bot immer angefordert. Er ist außerdem Voraussetzung für die optionalen FAQ-Auto-Antworten. Die Auto-Antworten lesen Nachrichten ausschließlich in offenen Tickets und antworten nur auf Nachrichten des Ticket-Erstellers. Der Bot antwortet nicht auf die Nachrichten des Teams und postet keine ungefragten Nachrichten in öffentlichen Kanälen.

1. Developer Portal → Application → **Bot**.
2. Unter **Privileged Gateway Intents** den Schalter **Message Content Intent** aktivieren und speichern.
3. In `.env` setzen, falls du auch automatische FAQ-Antworten möchtest:

```env
DISCORD_ENABLE_AUTO_REPLIES=true
```

4. Website/Bot neu starten (`npm start`).

Die vorbereiteten Antworten decken aktuell gezielte FAQ-Themenbereiche ab, darunter Servereinträge, Bearbeitung und Freigabe, Wartezeiten, Roblox-Servercodes, Discord-Login, Support-Server-Beitritt, Upvotes, Kommentare, Premium-Codes und Rahmen, Partnerschaften, Kontolöschung, Sperren, Datenschutz, Website- und Browserprobleme, mobile Nutzung, Ticket-Transkripte, Screenshots und allgemeine Fehlerhilfe. Nicht erkannte oder mehrdeutige Fragen bleiben bewusst unbeantwortet. Es gibt keine generische Fallback-Antwort. So werden keine falschen Hilfetexte auf beliebige Nachrichten gesendet.

### Konto- und Serverdaten für persönliche Antworten

Direkt nach der Ticket-Begrüßung erscheint eine freiwillige Zustimmung. Wenn der Nutzer ablehnt, funktionieren nur die allgemeinen FAQ-Antworten. Nach Zustimmung und solange die ticketbezogene Freigabe gültig ist, liest der Bot für die automatische Hilfe eine eng begrenzte Auswahl aus der EH-Datenbank:

- EH-Benutzername, Discord-Verknüpfungsstatus und Profil-Erstellungsdatum.
- Eigene Server: Name, Status, Eintragsdatum, Upvotes, Aufrufe, Discord-/Spiel-Klicks, Anzahl der Kommentare und aktiven Premium-Status samt gewähltem Rahmen.
- Gesamtanzahl der vom Nutzer veröffentlichten Kommentare.
- Zeitpunkt der letzten Serverbearbeitung, um die verbleibende 2-Stunden-Sperre zu erklären.

Damit kann er z. B. „Wie lange gibt es mein Profil?“, „Wie viele Upvotes hat mein Server?“, „Welchen Status hat mein Server?“, „Wie viele Kommentare hat er?“ oder „Wann kann ich ihn wieder bearbeiten?“ anhand aktueller Daten beantworten. Die Abfragen nutzen ausschließlich das Discord-Konto des Ticket-Erstellers, nicht beliebige Nutzernamen.

**Nicht Teil der automatischen Konto-Auswertung:** Passwort-Hashes, E-Mail-Adressen, Discord-Tokens, private Discord-Nachrichten und private Roblox-Server-Codes. Die manuelle, schreibgeschützte Supportansicht kann einen gespeicherten Server-Code anzeigen; dies wird gesondert im Zustimmungsdialog genannt. Vor einem Claim verfällt die Bot-Freigabe spätestens nach 24 Stunden; nach Claim läuft die Supportansicht nach 15 Minuten ab. Widerruf, Unclaim, Teamwechsel oder Ticket-Schließung beenden den Zugriff.

**Wichtig zur Vote-Statistik:** Die Begrenzung wird über einen Browser-Cookie umgesetzt: regulär 24 Stunden, für Nutzer mit aktivem EH-Login und bestätigter Mitgliedschaft im Support-Discord 12 Stunden. Wenn der Nutzer beim Upvote eingeloggt ist, werden EH-User-ID und Discord-ID zusätzlich nur für die optionale DM-Erinnerung gespeichert. Es gibt keine persönliche Vote-Historie-Seite; der Bot kann die öffentlichen Upvote-Zahlen deiner Server anzeigen, aber keine Liste deiner einzelnen Abstimmungen.

Die Antworten sind regel- und datenbasiert (thematische FAQ-Regeln und dynamische Kontodaten), kein frei formulierender KI-Chatbot. Für unbekannte oder mehrdeutige Fragen antwortet der Bot gar nicht; kritische Entscheidungen wie Freigaben, Sperren oder Kontolöschungen bleiben beim Team.

**Team-Bewerbungen:** Der Bot verweist auf das Appy-Panel im EH-Discord-Kanal: https://discord.com/channels/1562865721200082955/1563459578148950116. Bewerbungen werden nicht im Supportticket angenommen. Der Auto-Reply enthält auch einen direkten „Appy-Bewerbung öffnen“-Button.

**Profilfreigabe beim Ticketstart:** Direkt unter der ersten Begrüßung fragt der Bot den Ticket-Ersteller, ob das zuständige Teammitglied sein EH-Profil und seine eingetragenen Server lesend ansehen darf. Der Nutzer kann „Konto-Infos erlauben“ oder „Nein, danke“ wählen. Die Freigabe ist freiwillig; normale Hilfe ist auch ohne Zustimmung möglich. Bei Zustimmung vor dem Claim wird der Antrag beim ersten Claim an den zuständigen Supporter gebunden; dann beginnt die 15-Minuten-Frist. Unclaim, Teamwechsel, Ticket-Schließung oder Widerruf beenden den Zugriff. Das ist eine regelbasierte FAQ-Funktion, kein KI-Chatbot und keine echte Live-Support-Person. Pro Nutzer und Ticket gibt es eine kurze Antwortsperre.

## 5. Ticket-Panel posten

1. Starte die Website mit `npm start`. Der Bot verbindet sich automatisch und sollte in Discord als **online** erscheinen.
2. Warte, bis im Terminal `Online als ...; Ticket-Befehl registriert` erscheint.
3. Öffne im EH-Support-Server den Kanal, in dem das Ticket-Panel stehen soll.
4. Führe `/ticket-setup` aus. Du benötigst die Berechtigung **Server verwalten**.
5. Wähle im Pflichtfeld `log_channel` den Textkanal, in dem Ticket-Logs und Transkripte landen sollen (zum Beispiel `#ticket-logs`).
6. Führe den Befehl im Kanal aus, in dem das Ticket-Panel erscheinen soll. Der Bot speichert den Logkanal und postet das Panel.
7. Nutzer klicken auf **Support-Ticket erstellen**. Der Bot erstellt einen privaten Kanal.

### Ticket-Aktionen

- **Ticket claimen:** Ein Supportmitglied übernimmt die Bearbeitung. Der Claim wird im Ticket angezeigt.
- **Claim freigeben:** Das zuständige Supportmitglied kann den Claim wieder lösen. Ein Administrator mit `Manage Channels` kann einen Claim übernehmen.
- **Ticket schließen:** Der Ersteller oder ein Supportmitglied kann das Ticket schließen. Der Bot archiviert zuerst das Transkript dauerhaft in SQLite, sendet es in den Logkanal und versucht die Abschluss-DM. Erst wenn die Archivierung erfolgreich war, löscht er den Ticketkanal automatisch. Scheitert die Archivierung, bleibt der Kanal zur Sicherheit bestehen.
- **Transkript:** Beim Schließen exportiert der Bot den Gesprächsverlauf chronologisch als TXT-Datei. Der vollständige Text wird dauerhaft in der SQLite-Tabelle `support_ticket_transcripts` aufbewahrt, als Datei in den ausgewählten Logkanal gesendet und dem Ticket-Ersteller per DM mit einer Abschlussnachricht zugeschickt. Wenn der Nutzer DMs deaktiviert hat, bleibt das Transkript trotzdem in SQLite und im Logkanal gespeichert; im Ticket erscheint ein Hinweis.

Profilfreigaben werden beim Freigeben oder Übernehmen eines Claims automatisch widerrufen.

## 6. Support-Login-Link nur mit Zustimmung

Der Button **Support-Zugriff anfragen** ist nur für das Teammitglied verfügbar, das das Ticket geclaimt hat. Der Bot postet im Ticket eine konkrete Zustimmungsanfrage an den Ticket-Ersteller.

- Der Ticket-Ersteller muss selbst **Zustimmen** oder **Ablehnen** klicken.
- Nach Zustimmung kann das geclaimte Teammitglied über **Support-Login-Link** einen Speziallink anfordern. Der Bot zeigt ihn ausschließlich als private/ephemere Antwort dem klickenden Teammitglied.
- Der Link ist 10 Minuten gültig, nur einmal einlösbar und an die Discord-ID des zuständigen Supporters gebunden. Der rohe Link-Token wird nicht in der Datenbank gespeichert. In Produktion muss `SITE_URL` eine HTTPS-Adresse sein.
- Der Supporter muss sich auf der Website mit genau diesem eigenen Discord-Konto anmelden. Das Discord-Konto muss bereits mit einem eigenen EH-Profil verknüpft sein. Bei einem falschen eingeloggten Konto muss er sich abmelden oder ein separates Browser-Profil verwenden.
- Nach Einlösung öffnet sich die EH-Profilseite des Ticket-Erstellers in einem deutlich gekennzeichneten **Support-Modus**. Diese Website-Sitzung ist maximal 15 Minuten und schreibgeschützt.
- Der Supporter kann das Profil und die Serveransicht ansehen. Auch ein privater Roblox-Server-Code kann auf der Serveransicht sichtbar sein; dies wird dem Nutzer in der Zustimmungsanfrage ausdrücklich mitgeteilt.
- **Nicht möglich:** Server oder Kontodaten ändern/löschen, Server eintragen, Upvotes abgeben, Kontoeinstellungen ändern, E-Mail-Adressen oder Passwörter sehen, Discord-Tokens erhalten oder die echte Discord-/EH-Sitzung des Nutzers übernehmen.
- Der Supporter kann die Ansicht über **Support-Modus beenden** jederzeit verlassen und kehrt zu seinem eigenen EH-Profil zurück.
- Der Nutzer kann die Zustimmung in Discord jederzeit widerrufen. Claim-Wechsel, Ticket-Schließen, Widerruf oder Ablauf beenden den Support-Modus beim nächsten Seitenaufruf.
- Link-Erstellung, Start, Ende, Widerruf und Ablauf werden im Admin-Dashboard protokolliert. Die Anwendungslogs maskieren den Link-Token.

Es handelt sich um eine Website-interne, nur lesende Supportansicht – nicht um eine Übernahme des Nutzerkontos und nicht um einen Discord-Login als Nutzer.

## 7. Admin-Dashboard

Unter `/admin` zeigt das Dashboard Botstatus, offene Tickets und die letzten Tickets mit Direktlink in Discord. Claim- und Profilzugriffs-Aktionen werden im optionalen Ticket-Log-Kanal protokolliert. Support-Sitzungen werden zusätzlich in der Datenbank protokolliert und im Admin-Dashboard angezeigt.

## 8. Start und Hosting

```powershell
npm install
npm start
```

Der Bot läuft im selben Node-Prozess wie die Website. Wird der Webserver gestoppt oder schläft der Hosting-Dienst ein, geht auch der Bot offline. Für dauerhaften Online-Status brauchst du einen dauerhaft laufenden Node-Host (kein reines statisches Hosting).

## 9. Häufige Probleme

- **Bot ist offline:** Token prüfen, Support-Server-ID prüfen, Terminal auf Discord-Loginfehler prüfen.
- **`/ticket-setup` fehlt:** Bot neu starten, prüfen ob `applications.commands` beim Einladen autorisiert wurde und ob der Bot im konfigurierten Support-Server ist. Nach dem Neustart kann die Registrierung des Befehls kurz dauern.
- **Transkript fehlt im Logkanal:** `/ticket-setup` erneut ausführen und einen normalen Textkanal auswählen. Dem Bot dort `Kanal ansehen`, `Nachrichten senden`, `Links einbetten` und `Dateien anhängen` geben.
- **Keine Abschluss-DM:** Der Nutzer muss Direktnachrichten von Servermitgliedern erlauben. Das Transkript bleibt trotzdem in SQLite und wird im Logkanal abgelegt.
- **Ticket kann nicht erstellt werden:** Dem Bot `Manage Channels`, `View Channel`, `Send Messages`, `Read Message History` und `Embed Links` geben. Prüfe auch die Kategorie-ID.
- **Support-Team sieht Tickets nicht:** `DISCORD_SUPPORT_ROLE_ID` muss die echte Rollen-ID enthalten; diese Rolle muss im Server existieren.
- **Claim-Button funktioniert nicht:** Prüfen, ob der Staff die konfigurierte Support-Rolle hat oder `Manage Channels` besitzt.
- **Profilzugriff wird abgelehnt:** Das ist beabsichtigt, wenn der Nutzer nicht zugestimmt hat. Der Supporter muss das Ticket claimen, bevor er eine Anfrage stellt.
- **Transkript enthält keine Nachrichtentexte / Bot zeigt Privileged Intent Error:** Message Content Intent im Developer Portal aktivieren und den Prozess neu starten. Dieser Intent ist für vollständige Transkripte erforderlich.
- **Auto-Antworten kommen nicht:** zusätzlich `DISCORD_ENABLE_AUTO_REPLIES=true` setzen und den Prozess neu starten.

## Sicherheit

Vergib dem Bot keine Administrator-Berechtigung. Veröffentliche weder Bot-Token noch Client Secret. Profilzugriff darf nur nach aktiver Zustimmung erfolgen; versuche nicht, Discord- oder EH-Anmeldedaten von Nutzern anzufordern. Tickets enthalten Discord-Nutzernamen/-IDs und Supportnachrichten; informiere Nutzer in deinen Datenschutz-Hinweisen über die Verarbeitung.

**Message Content Intent:** Im Discord Developer Portal unter deiner Application → Bot → Privileged Gateway Intents aktivieren. Für die REST-Mitgliedschaftsprüfung des Support-Servers ist der Guild Members Gateway Intent nicht nötig; der Bot fragt nur ein einzelnes Mitglied per Discord REST ab.


## Ticket-Oberfläche ab Version 3.12

- Ticketstart, Begrüßung und optionale Profilfreigabe werden in einer kompakten Nachricht gruppiert.
- Die Zustimmung wird direkt in dieser Nachricht gegeben oder abgelehnt. Es gibt keine zusätzliche automatische Kontodaten-Zusammenfassung im Ticketkanal.
- Die Aktionsbuttons passen sich dem Status an: Claim/Unclaim und Schließen bleiben sichtbar; Profilansicht und Support-Link erscheinen nur bei gültiger, an den aktuellen Bearbeiter gebundener Freigabe.
- Die Buttons zur Zustimmung oder zum Widerruf werden in derselben Ticketkarte aktualisiert.
- Die Kurzfrage `Profilalter` löst die kontobezogene Antwort mit dem echten Profil-Erstellungsdatum aus, sofern der Nutzer zugestimmt hat.


## Website-Statuspanel (Version 3.13.0)

Führe im Support-Discord als Administrator `/status panel` aus. Optional kannst du einen Textkanal auswählen; ohne Auswahl wird der aktuelle Kanal verwendet. Der Bot benötigt dort „Kanal ansehen“, „Nachrichten senden“ und „Links einbetten“. Die ausführende Person benötigt „Server verwalten“.

Das Panel prüft `SITE_URL/health` und aktualisiert seine bestehende Nachricht ungefähr jede Minute. Stelle deshalb sicher, dass `SITE_URL` die URL ist, unter der die Website vom Bot-Prozess aus erreichbar ist. Eine lokale `http://localhost:3000`-Adresse ist nur für Bot und Website auf demselben Rechner geeignet.


## Live-Ingame-Serverauswahl (Version 3.13.0)

Beim Eintragen und Bearbeiten eines EH-Servers kann ein aktiver Emergency-Hamburg-Server aus einer durchsuchbaren Liste ausgewählt werden. Die Auswahl zeigt Besitzer, Spielerzahl, maximale Plätze, Warteschlange und Voll-Status. Gespeichert wird die `privateServerId`; neu gewählte IDs werden serverseitig gegen die öffentliche EH-API geprüft.

## Website-Statuspanel (Version 3.13.0)

Mit `/status panel` kann ein Server-Administrator eine Statusnachricht in einem Textkanal veröffentlichen. Der Bot muss dort „Kanal ansehen“, „Nachrichten senden“ und „Links einbetten“ dürfen. Das Panel prüft `SITE_URL/health` und aktualisiert seine bestehende Nachricht ungefähr jede Minute. `SITE_URL` muss für den Bot-Prozess erreichbar sein; `localhost` funktioniert nur, wenn Website und Bot auf demselben Rechner laufen.

## Verhalten bei unbekannten Fragen

Der FAQ-Bot antwortet nur auf Nachrichten des Erstellers in dessen offenem Ticket im konfigurierten Support-Server. Er ignoriert Teammitglieder, Bots, Webhooks, Nachrichten außerhalb offener Tickets und Anhänge ohne Text. Wenn keine passende Regel und keine erlaubte persönliche Kontodaten-Antwort passt, sendet der Bot **gar nichts**.


## Partner-Discord-Upvotes (Version 4.0.0)

Serverbesitzer verbinden ihren Discord-Server direkt im EH-Profil mit ihrem EH-Servereintrag. Der Bot wird mit den Scopes `bot` und `applications.commands` installiert. Danach stehen im Partner-Discord diese Befehle bereit:

- `/upvote` – gibt dem EH-Eintrag einen Upvote, der mit diesem Discord-Server verbunden ist.
- `/eh-server` – zeigt den verknüpften EH-Eintrag und optional den Ingame-Live-Status.

Ein Discord-Server kann nur einem EH-Eintrag zugeordnet werden. Selbst-Upvotes sind gesperrt. Regulär gilt 24 Stunden Cooldown; Mitglieder des konfigurierten EH-Support-Servers erhalten 12 Stunden. Der FAQ-Handler liest weiterhin keine normalen Nachrichten aus Partner-Servern.

Für das Verbinden muss in OAuth2 → Redirects zusätzlich `https://DEINE-DOMAIN/profile/discord-guild/callback` eingetragen und unter Installation der Guild-Install-Kontext aktiviert sein. Details und Railway-Volume-Anleitung: `RAILWAY-SETUP.md`.


## Partner-Discord-Begrüßung (Version 4.1)

Wenn der Bot neu zu einem Partner-Discord hinzugefügt wird, sendet er einmalig eine Discord Components V2-Begrüßung. Der Bot sucht zuerst einen Textkanal, dessen Name `chat`, `hauptchat`, `allgemein`, `general`, `community`, `lobby` oder `talk` enthält. Wenn kein passender Name gefunden wird, verwendet er den obersten Textkanal, in dem er `View Channel` und `Send Messages` besitzt. Die Begrüßung enthält Links zum EH-Serververzeichnis und zum Servereintrag. Bereits bekannte Server erhalten beim normalen Neustart keine erneute Werbung.

## Upvotes (Version 4.2)

- Website und Discord `/upvote` erlauben Serverbesitzern gleichermaßen, den eigenen Eintrag zu unterstützen.
- Beide Upvote-Wege teilen den Cooldown bei Discord-verknüpften Website-Konten.

## Premium-Unterstützung (Version 4.2)

- Der Bot kann nach freiwilliger Profilfreigabe den aktiven Premium-Status und den gewählten Rahmen eines eigenen Servers anzeigen.
- Premium-Codes werden ausschließlich über `/premium` im EH-Support-Discord erstellt, sind einmalig einlösbar und können ab 4.4.0 von einer Stunde bis 365 Tage oder unbefristet gelten.
- Die Auswahl und Verwaltung der Premium-Rahmen erfolgt im Premium Hub: `/premium`.
- Sternebewertungen, Likes und Monats-Awards sind nicht mehr Bestandteil der Website. Upvotes und Kommentare bleiben erhalten.


## Premium-Code-Verwaltung (Version 4.3.0)

Premium-Codes werden ausschließlich im konfigurierten Support-Discord verwaltet. Führe dort `/premium` aus. Das private Panel bietet drei Aktionen: Code erstellen, Code löschen und Aktive Code-Liste.

Zugriff haben Mitglieder mit der Discord-Berechtigung **Administrator**. Alternativ kann eine eigene Rolle über `DISCORD_PREMIUM_ADMIN_ROLE_ID` freigeschaltet werden. Trage dafür die Rollen-ID aus dem EH-Support-Discord in Railway Variables ein. Auch diese Rolle kann den Befehl ausschließlich im Support-Server verwenden.

Die vollständigen Codes werden nur nach der Erstellung privat angezeigt. In der aktiven Liste erscheinen nur maskierte Codes. Das Löschen sperrt unbenutzte Codes, ohne Audit-Daten zu entfernen.

## Premium-Rolle im EH-Support-Discord (Version 4.5.0)

Die Premium-Rolle wird ausschließlich im `DISCORD_SUPPORT_GUILD_ID` vergeben – nicht im Partner-Discord, der mit einem Servereintrag verknüpft ist. Der Discord-Account des EH-Serverbesitzers bekommt `EH Premium`, sobald mindestens einer seiner eigenen Server aktives Premium hat. Nach Ablauf oder Widerruf aller aktiven Premium-Laufzeiten wird die Rolle automatisch entfernt.

Voraussetzungen im EH-Support-Discord:
- Bot ist Mitglied des Support-Servers.
- Bot hat `MANAGE_ROLES`.
- Die höchste Bot-Rolle steht oberhalb von `EH Premium`.
- Der Premium-Nutzer ist Mitglied im Support-Server.

Variablen: `DISCORD_PREMIUM_ROLE_NAME=EH Premium` (optional) und `DISCORD_PREMIUM_ROLE_ID=` (optional, für eine vorhandene Rolle). Die Partner-Discord-Installationsberechtigung kann auf `DISCORD_SERVER_BOT_PERMISSIONS=19456` bleiben; `MANAGE_ROLES` ist dort nicht nötig.
## Premium-Rolle und flexible Code-Laufzeiten (4.4.0)

Die Code-Laufzeit im `/premium`-Erstellungsdialog kann z. B. `1h`, `1d`, `3d`, `7d`, `10d`, `14d`, `30d`, `90d`, `365d` oder `perma` sein. Freie Werte im Format `Nh` und `Nd` sind bis 365 Tage möglich. Wenn ein EH-Server Premium einlöst und mit einem Partner-Discord verbunden ist, weist der Bot dem Discord-Account des Serverbesitzers die Rolle `EH Premium` zu. Nach Ablauf des Premium-Zeitraums wird sie beim nächsten Synchronisierungslauf entfernt (normalerweise innerhalb einer Minute). Der Bot muss dafür `MANAGE_ROLES` besitzen und seine höchste Rolle muss oberhalb von `EH Premium` stehen.


## Upvotes ab Version 4.6.0

Website-Upvotes erfordern eine Anmeldung mit EH-Konto. Die Identität wird geräteübergreifend an die interne Nutzer-ID gebunden. Bei verknüpftem Discord-Konto teilen Website und Discord `/upvote` dieselbe Discord-ID und denselben Cooldown. Der `/upvote`-Befehl funktioniert nur für Personen, deren Discord-Konto mit einem EH-Profil verknüpft ist. Unverknüpfte Discord-Nutzer erhalten einen Hinweis zum Login.
