# EH Roleplay 3.4.0

## Member login and profile hub
- Discord login is reduced to a clear, compact sign-in card with one primary action and only essential fallback information.
- Member profile hub removes redundant explanatory copy, account ID, registration date and quota badge; it focuses on the connected Discord identity and direct server actions.
- Original navy / blue EH Roleplay visual identity is retained.

## Discord support bot
- Added `discord.js` Gateway bot running in the same long-lived Node.js process as the website.
- Bot sets an online presence and registers `/ticket-setup` in the configured support guild.
- Ticket panel button creates private channels with user, bot and optional staff-role permission overwrites.
- Ticket owner or staff can close a ticket; channel is retained and user send permission is removed.
- Optional ticket logs, category and staff role are configurable via environment variables.
- Opt-in keyword auto-replies are limited to open tickets and protected by a per-user/channel cooldown.
- Admin dashboard shows bot connection status, open ticket counts and latest ticket links.

## Data and setup
- Additive SQLite `support_tickets` table; existing application records are preserved.
- Added `SUPPORT-BOT-EINRICHTUNG.md` with updated bot permissions, Message Content Intent setup and ticket-panel instructions.
- Auto-replies are disabled until Message Content Intent is enabled and `DISCORD_ENABLE_AUTO_REPLIES=true` is set.
