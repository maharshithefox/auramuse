# AURA MUSE — Telegram Group Manager

A Telegram group moderation bot built with Cloudflare Workers and Cloudflare D1.

## Features
- Automatic welcome messages with `{name}` and `{group}` placeholders
- Admin-only ban, unban, kick, mute, unmute, promote and demote commands
- Delete a replied-to message with `/del`
- Help command with `/help`

## Setup
1. Create a Telegram bot with @BotFather.
2. Create a Cloudflare D1 database named `aura-muse-group-manager`.
3. Put its database ID in `wrangler.toml`.
4. Apply `schema.sql` with `npx wrangler d1 execute aura-muse-group-manager --file=schema.sql`.
5. Run `npm install` and `npx wrangler login`.
6. Set the token with `npx wrangler secret put BOT_TOKEN`.
7. Deploy using `npx wrangler deploy`.
8. Set the Telegram webhook to your deployed Worker URL.
9. Add the bot to your group as an administrator and grant moderation permissions.

See `src/worker.js` for the command implementation.