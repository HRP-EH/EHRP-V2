# Update auf EH Roleplay 3.13.0

1. Stoppe den bisherigen Prozess mit `STRG + C`.
2. Entpacke die neue ZIP in einen neuen Ordner.
3. Übernimm deine bisherige `.env`, `data/` und `uploads/`.
4. Installiere/aktualisiere Abhängigkeiten mit `npm install`.
5. Starte mit `npm start`.
6. Führe im EH-Support-Discord `/status panel` aus und wähle optional den Zielkanal. Dafür brauchst du im Discord-Server „Server verwalten“; der Bot braucht im Zielkanal „Kanal ansehen“, „Nachrichten senden“ und „Links einbetten“.

## Was du nach dem Update siehst
- Beim Server eintragen/bearbeiten erscheint eine durchsuchbare Auswahl aktiver EH-Ingame-Server mit Live-Spielerzahlen.
- `/status panel` postet ein Website-Statuspanel, das anschließend etwa jede Minute automatisch aktualisiert wird.
- Der Support-Bot umfasst 81 gezielte FAQ-Themen. Unbekannte oder fachfremde Fragen bleiben unbeantwortet; es gibt keinen pauschalen Fallback mehr.

Es sind keine neuen `.env`-Variablen erforderlich. `SITE_URL` muss auf die von Discord erreichbare öffentliche Website-Adresse zeigen. `localhost` funktioniert nur, wenn der Bot auf demselben Rechner/Netzwerk läuft und die Website dort erreichbar ist.

## Auto-Antworten
Die FAQ-Regeln sind auf konkrete EH-Roleplay-Themen begrenzt. Es wurden typische Fragen und bewusst fachfremde/mehrdeutige Nachrichten getestet. Unbekannte Nachrichten lösen keine Bot-Antwort aus. Der bestehende Schutz bleibt: nur Ticket-Ersteller, nur eigenes offenes Ticket, keine Staff-/Bot-/Webhook-Nachrichten.
