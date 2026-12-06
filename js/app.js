const { loadRecords: loadLegacyRecords } = window.FarmRecords;
const { filterRecords, formatMoney, makeCsv, summarize } = window.FarmLedger;
const API = 'http://localhost:8080/api/transactions';
const byId = id => document.getElementById(id);
const form = byId('entryForm'), dateInput = byId('date'), rows = byId('entryRows');
const filterInputs = { crop: byId('filterCrop'), category: byId('filterCategory'), from: byId('filterFrom'), to: byId('filterTo') };
let records = [], editingId = null, apiOnline = false;
function today() { const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
function setStatus(message, kind='') { const el=byId('appStatus'); el.textContent=message; el.className=`status-message ${kind}`; }
function toAPI(r) { return {date:r.date,type:r.type,amount:Number(r.amount),category:r.category,crop:r.crop,paid_by_or_received_by:r.party||'',notes:r.description}; }
function fromAPI(r) { return {id:String(r.id),date:r.date,type:r.type,amount:Number(r.amount),category:r.category,crop:r.crop,party:r.paid_by_or_received_by||'',description:r.notes}; }
async function request(url, options={}) { const response=await fetch(url,{...options,headers:{'Content-Type':'application/json',...(options.headers||{})}}); if(!response.ok){let message=`Request failed (${response.status})`; try{message=(await response.json()).error||message;}catch{} throw Error(message);} return response.status===204?null:response.json(); }
async function syncLegacy() {
  if (localStorage.getItem('farm-management-api-import-v1')) return;
  const legacy=loadLegacyRecords();
  if (legacy.length) { for (const record of legacy) await request(API,{method:'POST',body:JSON.stringify(toAPI(record))}); }
  localStorage.setItem('farm-management-api-import-v1','done');
}
async function refresh() {
  try {
    await request('http://localhost:8080/api/health');
    await syncLegacy();
    records = (await request(API)).map(fromAPI);
    apiOnline = true;
    setStatus('Connected to the database. Records are loaded from the server.', 'success');
  } catch (error) {
    apiOnline = false;
    records = [];
    setStatus(`Database/API unavailable. Could not load server records. ${error.message}`, 'error');
  }
  render();
}
function currentFilters() { return Object.fromEntries(Object.entries(filterInputs).map(([key,input])=>[key,input.value])); }
function render() {
  const totals=summarize(records); byId('incomeTotal').textContent=formatMoney(totals.income); byId('expenseTotal').textContent=formatMoney(totals.expense);
  const balance=totals.income-totals.expense; byId('balanceTotal').textContent=formatMoney(balance); byId('balanceTotal').className=balance>=0?'positive':'negative';
  const cropFilter=filterInputs.crop, selected=cropFilter.value, crops=[...new Set(records.map(r=>r.crop).filter(Boolean))].sort();
  cropFilter.replaceChildren(new Option('सभी',''),...crops.map(c=>new Option(c,c))); cropFilter.value=crops.includes(selected)?selected:'';
  rows.replaceChildren(); const visible=filterRecords(records,currentFilters()).slice().sort((a,b)=>b.date.localeCompare(a.date)); byId('emptyMessage').hidden=visible.length>0;
  for(const record of visible) rows.append(createRow(record));
}
function createRow(record) {
  const row=document.createElement('tr'); const values=[record.date,record.type==='income'?'आमदनी':'खर्च',record.category||'अन्य',record.crop,record.party||'—',record.description,formatMoney(Number(record.amount))];
  for(const value of values){const cell=document.createElement('td');cell.textContent=value;if(String(value).startsWith('₹'))cell.className='amount';row.append(cell);}
  const cell=document.createElement('td'),actions=document.createElement('div'); actions.className='row-actions';
  const edit=document.createElement('button');edit.type='button';edit.className='secondary';edit.textContent='बदलें';edit.addEventListener('click',()=>startEdit(record));
  const remove=document.createElement('button');remove.type='button';remove.className='danger';remove.textContent='हटाएँ';remove.setAttribute('aria-label',`${record.description} रिकॉर्ड हटाएँ`);remove.addEventListener('click',()=>removeRecord(record));actions.append(edit,remove);cell.append(actions);row.append(cell);return row;
}
function startEdit(record){editingId=record.id;for(const field of ['type','crop','date','amount','category','party','description'])byId(field).value=record[field]??'';byId('submitButton').textContent='बदलाव सेव करें';byId('cancelEdit').hidden=false;form.scrollIntoView({behavior:'smooth',block:'center'});}
function resetForm(){editingId=null;form.reset();dateInput.value=today();byId('submitButton').textContent='हिसाब सेव करें';byId('cancelEdit').hidden=true;}
async function removeRecord(record) {
  if (!confirm('Remove this record?')) return;
  try {
    if (!apiOnline) throw Error('Database is not connected. Nothing was deleted.');
    await request(`${API}/${encodeURIComponent(record.id)}`, {method:'DELETE'});
    await refresh();
  } catch (error) {
    apiOnline = false;
    setStatus(`Delete failed. No local fallback was used. ${error.message}`, 'error');
  }
}
form.addEventListener('submit', async event => {
  event.preventDefault();
  const record = {id:editingId||String(Date.now()),type:byId('type').value,crop:byId('crop').value.trim(),date:dateInput.value,amount:Number(byId('amount').value),category:byId('category').value,party:byId('party').value.trim(),description:byId('description').value.trim()};
  if (!record.crop || !record.category || !record.date || !record.description || !Number.isFinite(record.amount) || record.amount <= 0) return;
  try {
    if (!apiOnline) throw Error('Database is not connected. Nothing was saved.');
    const saved = await request(editingId ? `${API}/${encodeURIComponent(editingId)}` : API, {method:editingId?'PUT':'POST',body:JSON.stringify(toAPI(record))});
    record.id = String(saved.id);
    if (editingId) records = records.map(item => item.id === editingId ? record : item); else records = [...records, record];
    resetForm();
    render();
    await refresh();
  } catch (error) {
    apiOnline = false;
    setStatus(`Save failed. Nothing was saved locally. ${error.message}`, 'error');
  }
});
byId('cancelEdit').addEventListener('click',resetForm);form.addEventListener('reset',()=>setTimeout(()=>{editingId=null;byId('submitButton').textContent='हिसाब सेव करें';byId('cancelEdit').hidden=true;},0));
Object.values(filterInputs).forEach(input=>input.addEventListener('change',render));byId('clearFilters').addEventListener('click',()=>{for(const input of Object.values(filterInputs))input.value='';render();});
byId('exportCsv').addEventListener('click',()=>{const selected=filterRecords(records,currentFilters());if(!selected.length){setStatus('डाउनलोड के लिए कोई रिकॉर्ड नहीं है।','warning');return;}const url=URL.createObjectURL(new Blob(['\ufeff'+makeCsv(selected)],{type:'text/csv;charset=utf-8'}));const link=document.createElement('a');link.href=url;link.download='farm-ledger.csv';link.click();URL.revokeObjectURL(url);});
dateInput.value=today();refresh();
