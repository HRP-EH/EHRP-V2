# EH Roleplay 4.5.0 – Premium-Rolle im Support-Discord

- Premium-Rollen werden ausschließlich im durch `DISCORD_SUPPORT_GUILD_ID` konfigurierten EH-Support-Discord verwaltet.
- Aktives Premium auf mindestens einem Server des Nutzers gibt dem verknüpften Discord-Konto eine Rolle im Support-Discord.
- Rolle wird bei Ablauf/Widerruf aller aktiven Premium-Server automatisch entfernt.
- Rollen können über `DISCORD_PREMIUM_ROLE_ID` fest vorgegeben werden; andernfalls wird `DISCORD_PREMIUM_ROLE_NAME` verwendet/erstellt.
- Alte Premium-Rollen-Zuweisungen in Partner-Discords werden, sofern der Bot dort noch Zugriff hat, zurückgenommen.
- Partner-Discord-Einladungen benötigen kein `MANAGE_ROLES` mehr; Standardberechtigung ist auf `19456` gesetzt.
