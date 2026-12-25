# EH Roleplay 3.0.0 – Redesign & Discord Login

## Design
- Complete responsive visual refresh with a polished dark navy / indigo visual system.
- New landing page with platform preview, live statistics, community feature cards, and clearer calls to action.
- Redesigned navigation, server cards, filters, forms, profile dashboard, account pages, footer, and admin styling.
- Responsive layouts for desktop, tablet, and mobile.

## Authentication
- New user sign-up and sign-in now use Discord OAuth2.
- Uses `identify` only; no email permission is requested.
- Authorization Code flow with `state` validation and PKCE (`S256`).
- Discord identity fields are added with non-destructive SQLite migrations.
- Existing accounts are kept and can use `/profile/legacy-login`, then connect Discord from the profile.
- Email-based registration is disabled for new users.

## Setup
- Configure `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `SITE_URL`, and `DISCORD_REDIRECT_URI`.
- Add the exact redirect URI in Discord Developer Portal: `/profile/auth/discord/callback`.
- Deploy over HTTPS and keep the client secret only in server environment variables.
