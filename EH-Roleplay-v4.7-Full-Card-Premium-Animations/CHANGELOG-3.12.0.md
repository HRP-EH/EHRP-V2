# EH Roleplay 3.12.0 — Clean Discord Ticket Flow

- Ticketstart now uses one compact panel instead of separate welcome, consent and account-summary messages.
- Consent is displayed as a short second embed on the same panel, with explicit allow/deny buttons.
- Staff actions are conditional: claim/unclaim and close are always available; profile view and support link appear only for an active, staff-bound grant; requesting access appears only when no active/pending grant exists.
- Consent decisions and revocation update the existing ticket panel rather than posting duplicate chat messages.
- Removed the unsolicited full account-data dump from the ticket channel. The bot answers account questions on demand after consent.
- Added shorthand recognition for `Profilalter`, `Kontoalter` and `Accountalter`.
- FAQ replies remain restricted to the ticket creator in their own open ticket.

No database migration is required. Existing `.env`, `data/` and `uploads/` remain unchanged.
