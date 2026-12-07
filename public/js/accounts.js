const byId = id => document.getElementById(id);
const form = byId('accountForm'), rows = byId('accountRows'), status = byId('accountStatus');
let accounts = [];
const typeName = { ASSET: 'संपत्ति', LIABILITY: 'देयता', EQUITY: 'पूँजी', INCOME: 'आमदनी', EXPENSE: 'खर्च' };
const systemName = { CASH: 'नकद', BANK: 'बैंक', CUSTOMER_RECEIVABLE: 'ग्राहकों से लेना', VENDOR_PAYABLE: 'विक्रेताओं को देना', OWNER_CAPITAL: 'मालिक की पूँजी', DRAWINGS: 'मालिक की निकासी', CROP_SALES: 'फसल बिक्री', OTHER_INCOME: 'अन्य आमदनी', SEEDS: 'बीज', FERTILIZERS: 'खाद / उर्वरक', LABOUR: 'मजदूरी', MACHINERY: 'मशीनरी', IRRIGATION: 'सिंचाई', ELECTRICITY: 'बिजली', TRANSPORT: 'परिवहन', RENT: 'किराया / पट्टा', ANIMAL_FEED: 'पशु आहार', OTHER_EXPENSE: 'अन्य खर्च' };

async function request(url, options = {}) {
  const response = await fetch(url, { ...options, credentials: 'same-origin', headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) } });
  const payload = response.status === 204 ? null : await response.json();
  if (!response.ok) throw new Error(payload?.error || `अनुरोध विफल (${response.status})`);
  return payload;
}
function setStatus(message, kind = '') { status.textContent = message; status.className = `status-message ${kind}`; }
function render() {
  const filter = byId('accountFilter').value, visible = accounts.filter(account => !filter || account.account_type === filter);
  rows.replaceChildren(); byId('accountEmpty').hidden = visible.length > 0;
  for (const account of visible) {
    const row = document.createElement('tr');
    for (const value of [account.account_code, systemName[account.system_key] || account.name, typeName[account.account_type] || account.account_type, account.is_system ? 'डिफ़ॉल्ट खाता' : 'आपका जोड़ा हुआ खाता']) {
      const cell = document.createElement('td'); cell.textContent = value; row.append(cell);
    }
    rows.append(row);
  }
}
async function refresh() {
  try {
    await request('/api/auth/me');
    accounts = await request('/api/accounts'); render();
    setStatus('खाते आपके फ़ार्म के चार्ट ऑफ़ अकाउंट्स में सुरक्षित हैं।', 'success');
  } catch (error) {
    accounts = []; render();
    setStatus(error.message === 'Please sign in' ? 'खाते देखने के लिए पहले डैशबोर्ड से साइन इन करें।' : `खाते लोड नहीं हुए। ${error.message}`, 'error');
  }
}
form.addEventListener('submit', async event => {
  event.preventDefault();
  const body = { account_code: byId('accountCode').value.trim(), name: byId('accountName').value.trim(), account_type: byId('accountType').value };
  try {
    await request('/api/accounts', { method: 'POST', body: JSON.stringify(body) });
    form.reset(); await refresh();
  } catch (error) { setStatus(`खाता सेव नहीं हुआ। जानकारी सुरक्षित है; फिर कोशिश करें। ${error.message}`, 'error'); }
});
byId('accountFilter').addEventListener('change', render);
refresh();
