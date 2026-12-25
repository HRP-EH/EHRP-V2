# EH Roleplay 3.6.0

## Discord Support Bot
- Added ticket claim / unclaim controls with visible assignee state.
- Added a profile access request flow requiring explicit approval by the ticket owner.
- Added a staff-only, ephemeral, read-only view of limited EH profile data after approval.
- Profile access expires after 15 minutes and can be revoked by the profile owner.
- Access is scoped to the ticket and the staff member who claimed it. Claim release/change and ticket closure revoke pending or active access grants.
- Profile view excludes passwords, password hashes, email addresses, Discord tokens, private messages and any impersonation/login capability.
- Added database audit records for requests, decisions, revocations and profile-view counts.
- Expanded German FAQ auto replies and limited them to messages written by the ticket owner in open ticket channels.
- Documented Message Content Intent and bot setup requirements.

## Database migration
- Added `claimed_by` and `claimed_at` to `support_tickets` when missing.
- Added `support_profile_access_requests` with expiry and view audit columns.
- Migrations are additive; existing users, servers, ratings and tickets are retained.
