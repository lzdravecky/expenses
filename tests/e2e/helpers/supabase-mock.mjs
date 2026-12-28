export function installSupabaseMock(page, { session = null, loginError = null, regularItems = [], paymentEvents = [], settings = {} } = {}) {
  return page.route('https://esm.sh/@supabase/supabase-js@2*', route => route.fulfill({
    status: 200,
    contentType: 'application/javascript',
    body: `
      const session = ${JSON.stringify(session)};
      const loginError = ${JSON.stringify(loginError)};
      const householdSettings = ${JSON.stringify({ credit_card_limit: 250, selected_saving_ids: null, ...settings })};
      const tables = {
        household_members: [{ household_id: 'house-1', role: 'owner', user_id: 'user-1', email: 'owner@example.com' }],
        categories: [{ id: 'category-1', name: 'Bežné výdavky', budget: 500 }],
        expenses: [],
        regular_items: ${JSON.stringify(regularItems)},
        regular_payment_events: ${JSON.stringify(paymentEvents)},
        savings: [
          { id: 'saving-1', name: 'Rezerva', balance: 1000, monthly: 0 },
          { id: 'saving-2', name: 'SP500', balance: 2500, monthly: 100 }
        ],
        saving_contributions: [{ id: 'contribution-1', saving_id: 'saving-2', month: '2026-12-01', amount: 300 }],
        incomes: [],
        income_months: [],
        allocations: [],
        credit_card_monthly: []
      };
      function query(table) {
        const rows = tables[table] || [];
        let singleResult = null;
        const q = {
          select() { return q; },
          eq() { return q; },
          is() { return q; },
          not() { return q; },
          in() { return q; },
          filter() { return q; },
          order() { return q; },
          limit() { return q; },
          insert() { return q; },
          update() { return q; },
          delete() { return q; },
          upsert(payload) {
            const incoming = Array.isArray(payload) ? payload : [payload];
            for (const value of incoming) {
              const index = rows.findIndex(row =>
                (value.id && row.id === value.id) ||
                (value.regular_item_id && row.regular_item_id === value.regular_item_id && row.due_date === value.due_date)
              );
              const saved = { ...(index >= 0 ? rows[index] : {}), ...value, id: value.id || (index >= 0 ? rows[index].id : 'event-' + rows.length) };
              if (index >= 0) rows[index] = saved;
              else rows.push(saved);
              singleResult = saved;
            }
            return q;
          },
          single() { return Promise.resolve({ data: singleResult || rows[0] || null, error: null }); },
          maybeSingle() {
            return Promise.resolve({ data: table === 'household_settings' ? householdSettings : null, error: null });
          },
          then(resolve, reject) {
            return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
          }
        };
        return q;
      }
      export function createClient() {
        return {
          auth: {
            onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
            async getSession() { return { data: { session }, error: null }; },
            async getUser() { return { data: { user: session?.user || null }, error: null }; },
            async signInWithPassword() {
              return loginError
                ? { error: { message: loginError } }
                : { error: null };
            },
            async signOut() { return { error: null }; }
          },
          from(table) { return query(table); },
          functions: {
            async invoke(name, { body } = {}) {
              return body?.action === 'public-key'
                ? { data: { publicKey: 'test-public-key' }, error: null }
                : { data: {}, error: null };
            }
          },
          async rpc() { return { data: null, error: null }; },
          channel() {
            const channel = { on() { return channel; }, subscribe() { return channel; } };
            return channel;
          },
          removeChannel() {}
        };
      }
    `
  }));
}
