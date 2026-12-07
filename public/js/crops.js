const byId = id => document.getElementById(id);
const form = byId('cropForm'), rows = byId('cropRows'), status = byId('cropStatus');
let entries = [];
async function request(url, options = {}) {
  const response = await fetch(url, { ...options, credentials: 'same-origin', headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) } });
  const payload = response.status === 204 ? null : await response.json();
  if (!response.ok) throw new Error(payload?.error || `अनुरोध विफल (${response.status})`);
  return payload;
}
function setStatus(message, kind = '') { status.textContent = message; status.className = `status-message ${kind}`; }
function kindName(kind) { return kind === 'CROP' ? 'फसल' : 'विभाग'; }
function render() {
  const filter = byId('cropFilter').value, visible = entries.filter(entry => !filter || entry.kind === filter);
  rows.replaceChildren(); byId('cropEmpty').hidden = visible.length > 0;
  for (const entry of visible) {
    const row = document.createElement('tr');
    for (const value of [entry.code, entry.name, kindName(entry.kind), entry.status === 'ACTIVE' ? 'सक्रिय' : 'निष्क्रिय']) {
      const cell = document.createElement('td'); cell.textContent = value; row.append(cell);
    }
    const cell = document.createElement('td'), edit = document.createElement('button');
    edit.type = 'button'; edit.className = 'secondary'; edit.textContent = 'बदलें'; edit.addEventListener('click', () => editEntry(entry));
    cell.append(edit); row.append(cell); rows.append(row);
  }
}
async function refresh() {
  try {
    await request('/api/auth/me'); entries = await request('/api/crops'); render();
    setStatus('फसल और विभाग आपके फ़ार्म में सुरक्षित हैं।', 'success');
  } catch (error) {
    entries = []; render();
    setStatus(error.message === 'Please sign in' ? 'सूची देखने के लिए पहले डैशबोर्ड से साइन इन करें।' : `सूची लोड नहीं हुई। ${error.message}`, 'error');
  }
}
function editEntry(entry) {
  byId('cropId').value = entry.id; byId('cropName').value = entry.name; byId('cropKind').value = entry.kind; byId('cropState').value = entry.status;
  byId('cropFormTitle').textContent = 'जानकारी बदलें'; byId('saveCrop').textContent = 'बदलाव सेव करें'; byId('cancelCropEdit').hidden = false;
  form.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function resetForm() {
  form.reset(); byId('cropId').value = ''; byId('cropKind').value = 'CROP'; byId('cropState').value = 'ACTIVE';
  byId('cropFormTitle').textContent = 'नई फसल या विभाग जोड़ें'; byId('saveCrop').textContent = 'सेव करें'; byId('cancelCropEdit').hidden = true;
}
form.addEventListener('submit', async event => {
  event.preventDefault(); const id = byId('cropId').value;
  const body = { name: byId('cropName').value.trim(), kind: byId('cropKind').value, status: byId('cropState').value };
  try { await request(id ? `/api/crops/${encodeURIComponent(id)}` : '/api/crops', { method: id ? 'PUT' : 'POST', body: JSON.stringify(body) }); resetForm(); await refresh(); }
  catch (error) { setStatus(`सेव नहीं हुआ। जानकारी सुरक्षित है; फिर कोशिश करें। ${error.message}`, 'error'); }
});
byId('cancelCropEdit').addEventListener('click', resetForm);
byId('cropFilter').addEventListener('change', render);
refresh();
