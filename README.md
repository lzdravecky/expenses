# Expenses

Personalizable monthly budget and expense tracker built with Vite, plain HTML, CSS and JavaScript. Household data is stored in Supabase and shared across signed-in household members.

## Local development

1. Install Node.js 22.12+.
2. Run `npm ci`.
3. Run `npm run dev` and open the local URL printed by Vite.

## Tests and build

- `npm test` runs the synchronization unit tests using Node's built-in test runner.
- The CI workflow runs unit tests, Playwright browser tests, and a production build on pull requests targeting `main` and on feature-branch pushes.
- The GitHub Pages deployment workflow repeats validation and deploys `dist/` after changes reach `main`.
- `npm run build` creates the production site in `dist/`.

## Household data and synchronization

Changes are persisted as record-level deltas. A device only updates records it changed and only deletes records that were present in its last synchronized snapshot, so an older browser copy does not delete records created on another device. Supabase Realtime refreshes the household view when another member changes shared data.

## Account deletion

Deleting an account requires password reauthentication. The household and its financial data are removed if the user is its only member. If other members remain, ownership transfers automatically to the member with the earliest household membership date; the household data remains available and the new owner sees an in-app notice.

## Reminders and push notifications

Reminder push notifications require browser notification permission and a supported browser with Push API and service-worker support. On iPhone and iPad, add Expenses to the Home Screen and open it as a web app before enabling push notifications. The deployed Supabase Edge Function checks registered devices every minute and sends reminders at the selected local time (Europe/Bratislava).

- **Dated reminders:** recurring payments and one-off terms can notify on their due date at the selected time.
- **Undated recurring payments:** enable a monthly reminder and choose a day from the 1st to the 28th and a time. The reminder is skipped for the current month once that payment is marked as paid.
- **Payment tracking:** recurring payments are grouped into dated and undated views. Undated payments have a monthly paid/unpaid status; the status resets with the calendar month. The overview shows the planned monthly amount, payment count and next dated payment.
- **History and notes:** payment details show payment history, reminder settings and a separately labeled note card when a note is present.

Notification taps open the app's GitHub Pages path (`/expenses/`), not the domain root.

## GitHub Pages

The `main` branch is built and deployed automatically through GitHub Actions.
