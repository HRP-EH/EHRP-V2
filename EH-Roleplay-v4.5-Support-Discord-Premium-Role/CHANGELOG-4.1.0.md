# EH Roleplay 4.1.0

## Server-Likes statt Sternebewertungen
- Neue Tabelle `server_likes` mit eindeutiger Zuordnung aus Server und EH-Nutzer.
- Bestehende Sternbewertungen werden einmalig in Likes umgewandelt; die Legacy-Tabelle wird anschließend entfernt.
- Like/Unlike-Route und Like-Anzeige auf Serverkarten, Top 10, Monatswertung und Detailseiten.
- Kommentare bleiben erhalten; die Detailseite führt sie unter „Community“.

## Upvotes
- Selbst-Upvotes sind jetzt auf Website und Discord einheitlich erlaubt.
- Beide Wege nutzen weiterhin den gemeinsamen Cooldown für verknüpfte Discord-Konten.

## Discord-Begrüßung
- Bei neuer Bot-Installation in einem Partner-Discord wird eine einmalige Components V2-Nachricht veröffentlicht.
- Kanalwahl bevorzugt Chat/Hauptchat/Allgemein; ansonsten wird der erste beschreibbare Textkanal genutzt.
- Begrüßungen werden in SQLite protokolliert und nach Neustarts nicht erneut gesendet.
- Der konfigurierte EH-Supportserver erhält keine zusätzliche Partner-Begrüßung.

## Datenschutz
- Datenschutzseite überarbeitet, Punkt 12 und Formular-Platzhalter entfernt.
- Kontaktweg auf den EH-Support-Discord verlinkt.
- Technische Verarbeitung von Likes, Upvotes, Discord-Serververknüpfungen, Supportfreigaben und Hosting beschrieben.

## Railway
- Bestehender Railway-Volume-Pfad `/app/data` bleibt unverändert.
- Keine neuen Umgebungsvariablen erforderlich.

- Neue Tabelle `bot_guild_welcomes` speichert versendete Partner-Begrüßungen, damit der Bot dieselbe Nachricht bei Neustarts nicht erneut sendet.
