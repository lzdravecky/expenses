# Expenses

Personalizable monthly budget and expense tracker built with Vite, plain HTML, CSS and JavaScript. Household data is stored in Supabase and shared across signed-in household members.

## Local development

1. Install Node.js 22.12+.
2. Run `npm ci`.
3. Run `npm run dev` and open the local URL printed by Vite.

## Tests and build

- `npm test` runs the synchronization unit tests using Node's built-in test runner.
- GitHub Actions also runs a Playwright browser smoke test and a production build on branch pushes and pull requests.
- `npm run build` creates the production site in `dist/`.

## Household data and synchronization

Changes are persisted as record-level deltas. A device only updates records it changed and only deletes records that were present in its last synchronized snapshot, so an older browser copy does not delete records created on another device. Supabase Realtime refreshes the household view when another member changes shared data.

## Account deletion

Deleting an account requires password reauthentication. The household and its financial data are removed if the user is its only member. If other members remain, ownership transfers automatically to the member with the earliest household membership date; the household data remains available and the new owner sees an in-app notice.

## Reminders and push notifications

Reminder push notifications require browser notification permission and a supported browser with Push API and service-worker support. On iPhone and iPad, add Expenses to the Home Screen and open it as a web app before enabling push notifications. The deployed Supabase Edge Function sends due reminders to registered devices at the selected local time (Europe/Bratislava), checked every minute. Notification taps open the app's GitHub Pages path (`/expenses/`), not the domain root.

## GitHub Pages

The `main` branch is built and deployed automatically through GitHub Actions.
