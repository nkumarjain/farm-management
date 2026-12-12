const byId = id => document.getElementById(id);
const form = byId('partyForm'), rows = byId('partyRows'), status = byId('partyStatus');
let parties = [];
const partySearch = document.createElement('input');
partySearch.type = 'search'; partySearch.id = 'partySearch'; partySearch.placeholder = 'Search name or mobile'; partySearch.setAttribute('aria-label', 'Search parties by name or mobile');
const partySearchLabel = document.createElement('label'); partySearchLabel.textContent = 'Search parties'; partySearchLabel.append(partySearch);
const partyFilterLabel = byId('partyFilter').closest('label');
partyFilterLabel?.parentElement.insertBefore(partySearchLabel, partyFilterLabel);

async function request(url, options = {}) {
  const response = await fetch(url, { ...options, credentials: 'same-origin', headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) } });
  const payload = response.status === 204 ? null : await response.json();
  if (!response.ok) throw new Error(payload?.error || `अनुरोध विफल (${response.status})`);
  return payload;
}
function setStatus(message, kind = '') { status.textContent = message; status.className = `status-message ${kind}`; }
function typeName(type) { return type === 'BOTH' ? 'ग्राहक और विक्रेता' : type === 'CUSTOMER' ? 'ग्राहक' : 'विक्रेता'; }
function visibleParties() {
  const filter = byId('partyFilter').value;
  const query = partySearch.value.trim().toLocaleLowerCase();
  return parties.filter(p => (!filter || p.party_type === filter || p.party_type === 'BOTH') && (!query || `${p.name} ${p.mobile || ''}`.toLocaleLowerCase().includes(query)));
}
function render() {
  const shown = visibleParties();
  rows.replaceChildren(); byId('partyEmpty').hidden = shown.length > 0;
  for (const party of shown) {
    const row = document.createElement('tr');
    for (const value of [party.party_code, party.name, party.mobile || '—', typeName(party.party_type), party.status === 'ACTIVE' ? 'सक्रिय' : 'निष्क्रिय']) {
      const cell = document.createElement('td'); cell.textContent = value; row.append(cell);
    }
    const cell = document.createElement('td'), edit = document.createElement('button'), ledger = document.createElement('a');
    edit.type = 'button'; edit.className = 'secondary'; edit.textContent = 'बदलें'; edit.addEventListener('click', () => editParty(party));
    ledger.className = 'button secondary'; ledger.href = `party-ledger.html?party_id=${encodeURIComponent(party.id)}&side=${party.party_type==='VENDOR'?'VENDOR':'CUSTOMER'}`; ledger.textContent = 'खाता देखें';
    cell.append(edit,ledger); row.append(cell); rows.append(row);
  }
}
async function refresh() {
  try {
    await request('/api/auth/me');
    parties = await request('/api/parties'); render();
    setStatus('पार्टियाँ आपके खाते में सुरक्षित हैं।', 'success');
  } catch (error) {
    parties = []; render();
    setStatus(error.message === 'Please sign in' ? 'पार्टियाँ देखने के लिए पहले डैशबोर्ड से साइन इन करें।' : `पार्टियाँ लोड नहीं हुईं। ${error.message}`, 'error');
  }
}
function editParty(party) {
  byId('partyId').value = party.id; byId('partyName').value = party.name;
  byId('partyMobile').value = party.mobile; byId('partyAddress').value = party.address;
  byId('partyType').value = party.party_type; byId('partyState').value = party.status;
  byId('partyMilkRate').value = (Number(party.default_milk_rate_paise||0)/100).toFixed(2);
  byId('partyFormTitle').textContent = 'पार्टी की जानकारी बदलें'; byId('saveParty').textContent = 'बदलाव सेव करें';
  byId('cancelPartyEdit').hidden = false; form.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function resetForm() {
  form.reset(); byId('partyId').value = ''; byId('partyType').value = 'CUSTOMER'; byId('partyState').value = 'ACTIVE'; byId('partyMilkRate').value='0';
  byId('partyFormTitle').textContent = 'नई पार्टी जोड़ें'; byId('saveParty').textContent = 'पार्टी सेव करें'; byId('cancelPartyEdit').hidden = true;
}
form.addEventListener('submit', async event => {
  event.preventDefault();
  const id = byId('partyId').value;
  const body = { name: byId('partyName').value.trim(), mobile: byId('partyMobile').value.trim(), address: byId('partyAddress').value.trim(), party_type: byId('partyType').value, status: byId('partyState').value, default_milk_rate: Number(byId('partyMilkRate').value||0) };
  try {
    await request(id ? `/api/parties/${encodeURIComponent(id)}` : '/api/parties', { method: id ? 'PUT' : 'POST', body: JSON.stringify(body) });
    resetForm(); await refresh();
  } catch (error) { setStatus(`सेव नहीं हुआ। जानकारी सुरक्षित है; फिर कोशिश करें। ${error.message}`, 'error'); }
});
byId('cancelPartyEdit').addEventListener('click', resetForm);
byId('partyFilter').addEventListener('change', render);
partySearch.addEventListener('input', render);
refresh();
