# EH Roleplay 3.9.0

## EH Support FAQ and consent improvements
- Added a first-ticket welcome reply followed immediately by an optional account-data consent prompt with explicit Allow / No thanks buttons.
- The consent explains the read-only profile and server details visible to the assigned supporter, including that ordinary support remains available if declined.
- Consent given before a claim is bound to the first assigned supporter. The 15-minute read-only window starts on claim. Existing unclaim, reassignment, ticket closure and revoke flows invalidate access.
- Corrected team-application guidance: all EH team applications use the Appy panel at https://discord.com/channels/1562865721200082955/1563459578148950116. The FAQ includes a direct Appy button.
- Expanded topic FAQ coverage for common website, Discord, Roblox, server-listing, profile, voting, awards, partnership, account, ticket, privacy and troubleshooting requests.
- Unmatched substantive messages receive a clarification prompt. Topic-specific cooldowns reduce duplicate answers while allowing different topics to be answered in quick succession.
- Auto-reply processing remains strictly limited to messages authored by the ticket creator in an open ticket in the configured support guild. Staff, bots, webhooks and public channels are ignored.

## Update
Keep `.env`, `data/` and `uploads/`. No new environment variables or database tables are required. Replace the application files and run `npm install` followed by `npm start`.
