# Expenses

Personalizable monthly budget and expense tracker. The project currently uses Vite and plain HTML, CSS and JavaScript.

## Local development

1. Install Node.js (20.19+ or 22.12+).
2. In the project folder run:

   ```bash
   npm install
   npm run dev
   ```

3. Open the local URL printed by Vite (normally http://localhost:5173).

## Current prototype features

- Monthly navigation and two perspectives: Life (category budgets) and Total (income, expenses, regular payments and planned savings).
- User-created categories with optional monthly budgets.
- Expense entry with description, amount, date, category and optional credit-card (KK) flag.
- Monthly credit-card payment total.
- Editable monthly income sources and a remaining travel allocation estimate.
- Regular payments with monthly, quarterly, annual or one-off frequency.
- Reminders for important dates such as insurance renewals and mortgage fixed-rate expiry.
- Savings and investment funds.
- Optional regular-payment and savings modules.
- Browser localStorage persistence.

## Current limitations

This is a front-end prototype. Data is stored only in the current browser and is not synchronized between devices. The travel amount is a planning estimate: monthly income minus category budgets, included regular payments and planned monthly savings contributions. Regular payments are represented as monthly equivalents; one-off payments count only in their selected month. Reminders are not counted as expenses.
