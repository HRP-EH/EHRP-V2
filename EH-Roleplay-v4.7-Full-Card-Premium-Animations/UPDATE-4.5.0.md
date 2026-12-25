# Update auf EH Roleplay 4.5.0

1. Neue Projektdateien deployen und `.env`, Railway Variables sowie das bestehende Volume `/app/data` behalten.
2. `DISCORD_SUPPORT_GUILD_ID` muss die ID des EH-Support-Discords sein.
3. Im EH-Support-Discord die Berechtigung **Rollen verwalten** der Bot-Rolle geben. Die Bot-Rolle muss oberhalb von `EH Premium` stehen.
4. Optional `DISCORD_PREMIUM_ROLE_NAME=EH Premium` setzen. Optional kann `DISCORD_PREMIUM_ROLE_ID` auf eine bereits vorhandene Rolle im Support-Discord zeigen.
5. Neu deployen. Der Bot synchronisiert die Rollen beim Start und anschließend ungefähr minütlich.

Die Rolle wird nicht in Partner-Discords vergeben. Bestehende Partner-Integrationen für `/upvote` und `/eh-server` bleiben davon unberührt.

Details siehe `PREMIUM-ROLLE-SUPPORT-DISCORD.md`.
