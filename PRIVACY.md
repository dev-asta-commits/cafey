# SyncFocus — Privacy Policy (draft)

_Status: working draft for legal review before public launch._

## What we collect

- **Account data:** email address, display name, optional password hash and
  OAuth account identifiers (Google/GitHub when enabled). Passwords are hashed
  by BetterAuth — we never store plaintext passwords.
- **Guest accounts:** choosing "continue as guest" creates a temporary account
  with a synthetic `guest_*@syncfocus.local` email. No real email is collected.
- **Usage data:** focus-session history (start/end/phase duration), room
  memberships, room chat messages and reactions, saved palettes, preferences
  (theme, background, zen mode), and friend connections.
- **Session cookie:** an HTTP-only, SameSite=Lax (Secure in production) cookie
  issued by BetterAuth to keep you signed in.
- **Operational logs:** structured request logs with request id, route, status,
  duration, IP address and user id. Passwords, tokens, cookies and secrets are
  redacted before logging. Raw logs are retained by the hosting log store for
  the operator-configured window.

## How we use it

To operate the service: authentication, synced focus timers, room chat,
leaderboards/profiles, palettes and preferences. We do not sell personal data.

## Guest accounts and expiry

Guest accounts and all of their data — preferences, palettes, sessions,
friendships, room memberships, focus sessions, hosted rooms, and messages posted
in other users' rooms — are **automatically deleted 30 days after account
creation** by the hourly guest purge (`backend/src/guests.ts`). Expired guest
sessions stop working immediately.

## Retention

| Data | Retention |
| --- | --- |
| Guest account + related data | 30 days from creation, then purged |
| Registered account data | Until account deletion |
| Chat messages | Until account/room deletion or account deletion request |
| Focus sessions | Until account deletion |
| Operational logs | Hosting log store retention (operator-configured) |

## Account deletion and data export

Self-serve deletion is not yet exposed in the UI. To request deletion or a copy
of your data, contact the operator. Manual deletion procedure:

```bash
# Dry run first — shows everything that will be removed
bun run --cwd backend delete:account -- --email user@example.com

# Delete
bun run --cwd backend delete:account -- --email user@example.com --confirm
```

Deletion removes the user, authored messages (including in other users' rooms),
hosted rooms, preferences and palettes, and cascades sessions, OAuth accounts,
friendships, room memberships and focus sessions. The operator should keep an
audit note of completed requests (without retaining the deleted content).

## What is not logged or shared

- No secrets, session tokens, cookies or passwords are written to logs.
- No third-party analytics or tracking scripts are included in the web app.
- Error reports (when an error-reporting vendor is configured) include error
  message/stack and request metadata, never request bodies or cookies.

## Contact

_Add the operator contact address / privacy email before launch._
