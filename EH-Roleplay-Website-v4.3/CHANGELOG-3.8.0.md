# EH Roleplay 3.8.0

## Fixes
- Fixed Discord OAuth sign-in when a user account does not yet own a server listing. The profile now renders the empty-server state without accessing `server.id`.

## Ticket transcript archive
- `/ticket-setup` now requires a `log_channel` text channel option and persists the selected channel per support guild in SQLite.
- Closing a ticket exports up to 5,000 messages in chronological order, including message contents, embed text and attachment URLs.
- Transcript text is retained in SQLite in `support_ticket_transcripts`.
- The bot posts the transcript as a `.txt` attachment in the configured log channel and DMs the ticket creator a closing message with the same transcript attached.
- If DMs are blocked, ticket closure still completes and the transcript remains stored and logged; the ticket channel receives a notice.
- Archive/DM failures are isolated from the ticket-close operation and are logged for administrators.

## Update
Keep `.env`, `data/` and `uploads/`. The new SQLite tables `support_bot_config` and `support_ticket_transcripts` are created automatically. Restart the app, then run `/ticket-setup` again and select the log channel.
