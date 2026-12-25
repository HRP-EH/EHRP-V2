# EH Roleplay 4.5.0 – Premium-Rolle im Support-Discord

Ab Version 4.5.0 wird die Rolle `EH Premium` **ausschließlich im EH-Support-Discord** vergeben. Sie wird nicht mehr in den einzelnen Partner-Discords verteilt.

## Funktionsweise

- Löst ein Discord-verknüpfter Besitzer einen Premium-Code für mindestens einen eigenen EH-Server ein, erhält sein Discord-Konto die Rolle `EH Premium` im Server `DISCORD_SUPPORT_GUILD_ID`.
- Die Rolle wird im Hintergrund ungefähr jede Minute synchronisiert.
- Hat ein Besitzer mehrere Premium-Server, reicht mindestens ein aktiver Premium-Server für die Rolle.
- Läuft Premium auf allen eigenen Servern ab oder wird es widerrufen, entfernt der Bot die Rolle.
- Ist der Besitzer nicht Mitglied des Support-Discords, wird die Vergabe übersprungen und beim nächsten Abgleich erneut versucht.
- Der Bot entfernt außerdem zuvor von v4.4 in Partner-Discords vergebene EH-Premium-Rollen, soweit er dort noch Zugriff hat.

## Railway-Variablen

```env
DISCORD_SUPPORT_GUILD_ID=DEINE_EH_SUPPORT_SERVER_ID
DISCORD_PREMIUM_ROLE_NAME=EH Premium
# Optional: ID einer bereits vorhandenen Premium-Rolle im Support-Discord
DISCORD_PREMIUM_ROLE_ID=
```

`DISCORD_SERVER_BOT_PERMISSIONS=19456` genügt für normale Partner-Discord-Installationen. `MANAGE_ROLES` wird nur im EH-Support-Discord benötigt und sollte dem Bot dort direkt über seine Serverrolle erteilt werden.

## Discord-Rollenhierarchie

1. Öffne Servereinstellungen → Rollen im EH-Support-Discord.
2. Gib der Bot-Rolle die Berechtigung **Rollen verwalten**.
3. Verschiebe die Bot-Rolle oberhalb der Rolle `EH Premium`.
4. Falls `DISCORD_PREMIUM_ROLE_ID` gesetzt ist, muss diese ID zu einer Rolle im EH-Support-Discord gehören. Ohne ID erstellt der Bot die Rolle bei Bedarf oder verwendet eine bestehende Rolle mit `DISCORD_PREMIUM_ROLE_NAME`.

Der Bot benötigt keine Administratorberechtigung.
