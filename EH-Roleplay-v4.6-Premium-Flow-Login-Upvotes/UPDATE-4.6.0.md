# Update auf EH Roleplay 4.6.0

1. Vor dem Deployment ein Backup von `/app/data/eh-roleplay.sqlite` erstellen.
2. Die vollständigen Projektdateien aus diesem Release deployen.
3. `.env`, Railway Variables und das bestehende Volume `/app/data` unverändert behalten.
4. Root Directory leer lassen, wenn `package.json` direkt im Repository-Hauptverzeichnis liegt.
5. Nach dem Deployment den Premium-Flow mit einem Testcode durchlaufen und Website-Upvotes mit eingeloggtem und ausgeloggtem Browser testen.

Es ist keine destruktive Datenbankmigration nötig. Bereits bestehende Upvotes bleiben sichtbar; alle neuen Website-Upvotes benötigen ein EH-Konto. Frühere anonyme Cookie-Stimmen können nicht rückwirkend einzelnen Konten zugeordnet werden und bleiben nur in der bisherigen Gesamtzahl enthalten. Für die gemeinsame Cooldown-Prüfung zwischen Website und Discord muss das Discord-Konto des Nutzers mit seinem EH-Profil verknüpft sein.

Premium-Code-Ablauf: Codeprüfung reserviert den Code nur in der EH-Sitzung für 15 Minuten. Die endgültige Einlösung erfolgt erst nach Server- und Rahmenauswahl. Mehrere gleichzeitige Einlösungsversuche werden durch ein bedingtes Datenbank-Update abgefangen.
