'use strict';

function normalizeSupportText(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\bkan\b/g, 'kann')
    .replace(/\bkomentare?\b/g, 'kommentare')
    .replace(/\bupvoten\b/g, 'upvote')
    .replace(/\s+/g, ' ')
    .trim();
}

function isShortFollowUp(value) {
  const text = normalizeSupportText(value);
  if (!text || text.length > 100) return false;
  return /^(?:ok|okay|ja|alles klar|verstehe|gut)?\s*(?:und\s+)?(?:wie|wo|was|wann|womit|welche|welcher|welches|warum|genau|denn|dann|jetzt)(?:\s+(?:denn|genau|jetzt|dann|bitte|mache ich das|geht das|funktioniert das|kann ich das))?$/.test(text)
    || /^(?:ok|okay|ja|alles klar|gut)\s+(?:und\s+)?(?:wie|wo|was|wann|womit|denn|dann)(?:\s+.*)?$/.test(text)
    || /^(?:wie genau|wo genau|und wie|und wo|und dann|was jetzt|wie geht das|wie mache ich das|kannst du das genauer erklaeren|bitte genauer)$/.test(text);
}

function buildContextualFollowUp(value, previousIntent, siteUrl, appyUrl) {
  if (!isShortFollowUp(value) || !previousIntent) return null;
  const base = String(siteUrl || '').replace(/\/$/, '');
  const appy = appyUrl || 'https://discord.com/channels/1562865721200082955/1563459578148950116';
  const answers = {
    team_application: {
      text: `So läuft die Team-Bewerbung ab:\n1. Öffne den Appy-Bewerbungskanal im EH-Discord.\n2. Suche dort das veröffentlichte Appy-Panel und starte es über dessen Button.\n3. Beantworte die Fragen direkt im Appy-Formular und sende deine Bewerbung ab.\n4. Den Status und eine Rückmeldung prüfst du ebenfalls im Appy-Panel.\n\nBewerbungen werden nicht im Supportticket oder auf der Website angenommen.`,
      url: appy, buttonLabel: 'Appy-Panel öffnen'
    },
    team_application_status: {
      text: `Öffne den Appy-Kanal und gehe zum Appy-Panel. Dort kannst du deine eingereichte Bewerbung und – sobald das Team sie bearbeitet hat – den aktuellen Status prüfen. Das Supportticket kann den Appy-Status nicht verändern.`,
      url: appy, buttonLabel: 'Appy öffnen'
    },
    server_submit: {
      text: `So trägst du deinen Server ein:\n1. Melde dich auf EH Roleplay mit Discord an.\n2. Öffne „Server eintragen“.\n3. Fülle Name, Beschreibung und Server-Code aus.\n4. Wähle – falls vorhanden – deinen Ingame-Server aus der Live-Liste.\n5. Prüfe deine Angaben und sende den Antrag ab.\n\nDanach kannst du den Prüfstatus in deinem Profil verfolgen.`,
      url: `${base}/submit`, buttonLabel: 'Server eintragen'
    },
    server_edit: {
      text: `Öffne dein EH-Profil und gehe zu „Dein Server“. Wähle dort „Bearbeiten“, ändere die gewünschten Angaben und speichere. Nach dem Speichern kann der Eintrag erneut geprüft werden; beachte die angezeigte Bearbeitungssperre.`,
      url: `${base}/profile`, buttonLabel: 'Zum Profil'
    },
    comment_how_general: {
      text: `So schreibst du einen Kommentar:\n1. Öffne die Serverliste.\n2. Wähle den Server aus, den du bewerten möchtest.\n3. Scrolle auf der Detailseite zum Bereich „Bewertungen“.\n4. Schreibe deinen Text in das Kommentarfeld und klicke auf „Kommentar veröffentlichen“.\n\nDafür musst du mit deinem EH-Profil angemeldet sein.`,
      url: `${base}/servers`, buttonLabel: 'Serverliste öffnen'
    },
    comment_how: {
      text: `Öffne die Detailseite des betreffenden Servers und scrolle zum Bereich „Bewertungen“. Unter dem Sterne-Formular findest du das Kommentarfeld. Text eingeben und anschließend „Kommentar veröffentlichen“ auswählen.`,
      url: `${base}/servers`, buttonLabel: 'Serverliste öffnen'
    },
    rating_how: {
      text: `Öffne die Detailseite des Servers. Im Bereich „Bewertungen“ wählst du bei „Deine Bewertung“ die gewünschte Sternezahl und klickst auf „Bewertung speichern“. Du musst dafür mit deinem EH-Profil angemeldet sein.`,
      url: `${base}/servers`, buttonLabel: 'Serverliste öffnen'
    },
    rating: {
      text: `Wähle auf der Serverseite im Bereich „Bewertungen“ deine Sternezahl aus und speichere sie. Eine bereits abgegebene Bewertung kannst du dort aktualisieren.`,
      url: `${base}/servers`, buttonLabel: 'Serverliste öffnen'
    },
    vote_how_personal: {
      text: `So gibst du einen Upvote ab:\n1. Öffne die Detailseite des Servers.\n2. Klicke rechts auf „Server upvoten“.\n3. Warte auf die Bestätigung.\n\nDas Limit beträgt 24 Stunden, bei bestätigter Mitgliedschaft im EH-Support-Discord 12 Stunden.`,
      url: `${base}/servers`, buttonLabel: 'Serverliste öffnen'
    },
    upvote_how_general: {
      text: `Öffne die Serverliste, wähle einen Server aus und klicke auf seiner Detailseite auf „Server upvoten“. Pro Browser gilt ein Limit von 24 Stunden; bestätigte Mitglieder des EH-Support-Discords können alle 12 Stunden abstimmen.`,
      url: `${base}/servers`, buttonLabel: 'Serverliste öffnen'
    },
    upvote_explain: {
      text: `Ein Upvote ist eine positive Stimme für einen Server. Er erhöht dessen öffentliche Upvote-Zahl und kann die Platzierung in der Top-10 beeinflussen. Zum Abstimmen öffnest du die Serverseite und wählst „Server upvoten“.`,
      url: `${base}/top10`, buttonLabel: 'Top 10 ansehen'
    },
    ingame_server_select: {
      text: `Öffne dein Profil und bearbeite deinen Server. Im Bereich „Emergency-Hamburg-Ingame-Server“ kannst du die Live-Liste durchsuchen. Wähle den passenden Eintrag aus und speichere die Änderung. Die privateServerId wird automatisch übernommen.`,
      url: `${base}/profile`, buttonLabel: 'Zum Profil'
    },
    ingame_server_id_help: {
      text: `Du musst die ID normalerweise nicht selbst kopieren. Öffne dein Profil, bearbeite den Server und suche im Feld „Emergency-Hamburg-Ingame-Server“ nach dem Servernamen. Wähle den passenden Treffer aus und speichere.`,
      url: `${base}/profile`, buttonLabel: 'Server bearbeiten'
    },
    registration: {
      text: `Öffne die Login-Seite, klicke auf „Mit Discord anmelden“ und bestätige die angezeigte Discord-Freigabe. Danach erstellt EH Roleplay dein Profil automatisch und leitet dich zu deinem Dashboard weiter. Eine E-Mail-Adresse ist nicht erforderlich.`,
      url: `${base}/profile/login`, buttonLabel: 'Mit Discord anmelden'
    },
    login: {
      text: `Gehe zur Login-Seite und wähle „Mit Discord anmelden“. Achte darauf, dass du im Browser mit dem Discord-Konto angemeldet bist, mit dem dein EH-Profil verknüpft ist. Nach der Bestätigung gelangst du zurück zu deinem Profil.`,
      url: `${base}/profile/login`, buttonLabel: 'Login öffnen'
    },
    upvote_reminder_enable: {
      text: `Melde dich bei EH Roleplay an und öffne dein Profil. Aktiviere dort die Einstellung für Upvote-DM-Erinnerungen. Damit eine Erinnerung gesendet werden kann, musst du beim Upvoten angemeldet sein und Discord-DMs vom EH-Bot erlauben.`,
      url: `${base}/profile`, buttonLabel: 'Profil öffnen'
    },
    top10: {
      text: `Die Top-10-Seite listet die aktuell bestplatzierten freigegebenen Server. Öffne die Rangliste und wähle einen Eintrag aus, um dessen Detailseite zu sehen.`,
      url: `${base}/top10`, buttonLabel: 'Top 10 öffnen'
    },
    top10_how: {
      text: `Die Rangliste findest du über „Top 10“ in der Navigation. Die Platzierung richtet sich nach den gespeicherten Upvotes freigegebener Server.`,
      url: `${base}/top10`, buttonLabel: 'Rangliste öffnen'
    },
    website_status_panel: {
      text: `Ein Administrator kann im EH-Support-Discord den Befehl /status panel ausführen und einen Textkanal auswählen. Der Bot veröffentlicht dort eine Statuskarte und aktualisiert sie regelmäßig.`,
      url: base || undefined, buttonLabel: 'Website öffnen'
    },
    partner_apply: {
      text: `Öffne die Partnerschaftsseite, lies die Voraussetzungen und sende dort deine Anfrage mit Community-Name, Link und einer kurzen Beschreibung der geplanten Zusammenarbeit.`,
      url: `${base}/partners`, buttonLabel: 'Partnerschaften öffnen'
    },
    server_delete: {
      text: `Öffne dein Profil, wähle deinen Server und nutze die Löschfunktion. Prüfe vorher, ob du wirklich den richtigen Eintrag ausgewählt hast. Falls die Löschoption nicht angezeigt wird, kann das Team den Fall im Ticket prüfen.`,
      url: `${base}/profile`, buttonLabel: 'Zum Profil'
    },
    profile_consent: {
      text: `Die Profilfreigabe kannst du direkt über die Zustimmungsbuttons in der Ticket-Nachricht erteilen oder ablehnen. Ohne Zustimmung bleibt der Kontozugriff deaktiviert; allgemeiner Support ist trotzdem möglich.`,
      url: undefined
    },
    support_guild_join: {
      text: `Öffne den EH-Support-Discord über den Einladungslink auf der Website. Wenn du bereits Mitglied bist, stelle sicher, dass du mit demselben Discord-Konto angemeldet bist, das du mit EH Roleplay verknüpft hast.`,
      url: `${base}/profile`, buttonLabel: 'Profil öffnen'
    }
  };

  const answer = answers[previousIntent];
  if (!answer) return null;
  return { intent: `followup_${previousIntent}`, contextIntent: previousIntent, ...answer };
}

module.exports = { normalizeSupportText, isShortFollowUp, buildContextualFollowUp };
