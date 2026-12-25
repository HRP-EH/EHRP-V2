# EH Roleplay 3.7.0 — Einmaliger Support-Login

## Neu
- Teammitglieder können nach aktiver Zustimmung des Ticket-Erstellers einen einmaligen EH-Support-Login-Link anfordern.
- Der Speziallink wird nur als ephemere/private Bot-Antwort an das geclaimte Teammitglied ausgegeben.
- Link-Tokens werden nur gehasht gespeichert, sind an das Discord-Konto des zuständigen Supporters gebunden, laufen nach 10 Minuten ab und sind nur einmal einlösbar.
- Falls der Supporter noch nicht auf der Website angemeldet ist, erfolgt die Anmeldung über Discord OAuth. Der Discord-Account muss mit einem eigenen EH-Profil verknüpft sein.
- Nach Einlösung wird eine separate Support-Sitzung mit der Profilansicht des Nutzers geöffnet. Diese ist maximal 15 Minuten und ausschließlich lesend.
- Support-Sitzungen können keine Server ändern/löschen, keine Einträge erstellen, keine Bewertungen abgeben und keine Kontoeinstellungen ändern.
- Ein sichtbarer Support-Modus-Banner zeigt an, wessen Profil betrachtet wird. Der Supporter kann jederzeit zurück zu seinem eigenen Profil wechseln.
- Zustimmung widerrufen, Claim wechseln, Ticket schließen oder Ablauf beenden die Support-Sitzung beim nächsten Seitenaufruf.
- Support-Link-Erstellung, Sitzungsstart, Ende, Ablauf und Widerruf werden im Admin-Dashboard protokolliert.
- Spezialtokens werden in HTTP-Anwendungsdiagnosen maskiert; Support-Link-Seiten verwenden `no-store` und `no-referrer`. In Produktion werden Support-Links nur über HTTPS ausgegeben.

## Sicherheit
- Es werden niemals Discord-Passwörter, OAuth-Tokens, EH-Passwörter oder reguläre Nutzer-Session-Cookies weitergegeben.
- Der Link funktioniert nur für das Discord-Konto des geclaimten Supporters.
- Das Support-Modul ist strikt auf `/profile` und die schreibgeschützte Serveransicht begrenzt; alle anderen Aktionen sind gesperrt.
- Alle Änderungen bleiben beim Konto-Inhaber. Der Support-Modus ist keine echte Übernahme des Kontos.
