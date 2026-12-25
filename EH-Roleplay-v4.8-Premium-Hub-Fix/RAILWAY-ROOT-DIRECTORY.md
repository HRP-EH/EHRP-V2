# Railway: Root Directory-Fehler beheben

Der Fehler `directory .../EH-Roleplay-Website-v4.1 does not exist` bedeutet, dass in Railway noch ein alter Unterordner als Root Directory gespeichert ist.

Wenn du die Projektdateien direkt in den Stamm deines GitHub-Repositorys hochgeladen hast, muss Railway wieder den Repository-Stamm verwenden:

1. Railway öffnen und deinen EH-Roleplay-Service auswählen.
2. Settings → Build → Root Directory öffnen.
3. Den alten Wert `/EH-Roleplay-Website-v4.1` entfernen und den Standard `/` verwenden.
4. Speichern und neu deployen.

Die ZIP `EH-Roleplay-v4.4-Premium-Roles-Railway.zip` ist bereits flach gepackt: `package.json`, `server.js` und `railway.json` liegen direkt im ZIP-Stamm. Lade beim GitHub-Web-Upload den Inhalt des entpackten ZIP-Stamms direkt in das Repository hoch, nicht in einen zusätzlichen Projekt-Unterordner.

Wenn du das Projekt absichtlich in einen Unterordner hochlädst, muss Root Directory exakt auf diesen vorhandenen Unterordner zeigen. Railway führt laut Dokumentation alle Build- und Deploy-Befehle in diesem Verzeichnis aus: https://docs.railway.com/builds/build-configuration
