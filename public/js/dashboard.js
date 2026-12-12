(() => {
  const formatMoney = paise => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(paise || 0) / 100);
  const day = new Date().toLocaleDateString('en-CA');
  const status = document.getElementById('dashboardStatus');
  const cardIds = { PURCHASE: 'todayPurchase', SALES: 'todaySales', PAYMENT: 'todayPayment', RECEIPT: 'todayReceipt' };
  let recentItems = [];
  const endpoints = {
    PURCHASE: ['/api/vouchers?type=PURCHASE', 'total_paise'], SALES: ['/api/vouchers?type=SALES', 'total_paise'],
    PAYMENT: ['/api/settlements?type=PAYMENT', 'amount_paise'], RECEIPT: ['/api/settlements?type=RECEIPT', 'amount_paise']
  };
  async function get(path) {
    const response = await fetch(path, { credentials: 'same-origin' });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Unable to load records');
    return data;
  }
  function row(type, record) {
    const tr = document.createElement('tr');
    const values = [record.transaction_date, record.transaction_number, record.party_name || '—', type, formatMoney(record.total_paise ?? record.amount_paise), record.status === 'CANCELLED' ? 'Cancelled' : 'Posted'];
    for (const value of values) { const td = document.createElement('td'); td.textContent = value; tr.append(td); }
    return tr;
  }
  (async () => {
    try {
      const resultSet = await Promise.all(Object.entries(endpoints).map(async ([type, [url]]) => {
        try { return [type, await get(url), null]; }
        catch (error) { if (/permission|forbidden/i.test(error.message)) return [type, [], error]; throw error; }
      }));
      const all = resultSet.flatMap(([type, rows]) => rows.map(item => ({ ...item, type })));
      for (const [type, rows, error] of resultSet) {
        const amountKey = endpoints[type][1];
        const todayTotal = rows.filter(item => item.transaction_date === day && item.status === 'POSTED').reduce((sum, item) => sum + Number(item[amountKey] || 0), 0);
        const node = document.getElementById(cardIds[type]); if (node) node.textContent = error ? '—' : formatMoney(todayTotal);
      }
      for (const [reportType, target] of [['CUSTOMER_OUTSTANDING', 'customerOutstanding'], ['VENDOR_OUTSTANDING', 'vendorOutstanding']]) {
        try {
          const rows = await get(`/api/reports?type=${reportType}`);
          document.getElementById(target).textContent = formatMoney(rows.reduce((sum, item) => sum + Number(item.balance_paise || 0), 0));
        } catch (error) {
          if (/permission|forbidden/i.test(error.message)) document.getElementById(target).textContent = '—';
          else throw error;
        }
      }
      recentItems = all;
      renderRecent();
      status.hidden = true;
    } catch (error) {
      status.textContent = `Dashboard data could not be loaded: ${error.message}`;
      status.className = 'status-message error';
    }
  })();
  function renderRecent() {
    const tbody = document.getElementById('recentTransactions');
    tbody.replaceChildren();
    const filterDate = document.getElementById('recentDateFilter').value;
    const filtered = recentItems.filter(item => !filterDate || item.transaction_date === filterDate);
    filtered.sort((a, b) => String(b.transaction_date).localeCompare(String(a.transaction_date)) || String(b.created_at || '').localeCompare(String(a.created_at || '')));
    for (const item of filtered.slice(0, 10)) tbody.append(row(item.type, item));
    document.getElementById('recentEmpty').hidden = filtered.length > 0;
  }
  document.getElementById('recentDateFilter').addEventListener('change', renderRecent);
  document.getElementById('dashboardDate').textContent = new Intl.DateTimeFormat('en-IN', { dateStyle: 'full' }).format(new Date());
})();
