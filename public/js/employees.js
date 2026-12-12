const byId = id => document.getElementById(id);
const form = byId('employeeForm'), rows = byId('employeeRows'), status = byId('employeeStatus');
const modules = ['PURCHASE','SALES','PAYMENT','RECEIPT','PARTIES','EMPLOYEES','ATTENDANCE','REPORTS','ACCOUNTS','CROPS','SETTINGS'];
const moduleName = { PURCHASE:'खरीद', SALES:'बिक्री', PAYMENT:'भुगतान', RECEIPT:'प्राप्ति', PARTIES:'पार्टियाँ', EMPLOYEES:'कर्मचारी', ATTENDANCE:'हाजिरी', REPORTS:'रिपोर्ट', ACCOUNTS:'खाते', CROPS:'फसल और विभाग', SETTINGS:'सेटिंग' };
const roleName = { OWNER_ADMIN:'मालिक / एडमिन', MANAGER:'मैनेजर', DATA_ENTRY_OPERATOR:'डेटा एंट्री ऑपरेटर', VIEWER:'केवल देखने वाला' };
let employees = [], permissionEmployeeId = null;
async function request(url, options = {}) {
  const response = await fetch(url, { ...options, credentials: 'same-origin', headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) } });
  const payload = response.status === 204 ? null : await response.json();
  if (!response.ok) throw new Error(payload?.error || `अनुरोध विफल (${response.status})`);
  return payload;
}
function setStatus(message, kind = '') { status.textContent = message; status.className = `status-message ${kind}`; }
function today() { const date = new Date(); return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`; }
function render() {
  rows.replaceChildren(); byId('employeeEmpty').hidden = employees.length > 1;
  for (const employee of employees) {
    const row = document.createElement('tr');
    for (const value of [employee.employee_code,employee.name,employee.mobile||'—',roleName[employee.role]||employee.role,employee.login_email?'लॉगिन चालू':'लॉगिन नहीं',employee.status==='ACTIVE'?'सक्रिय':'निष्क्रिय']) {
      const cell=document.createElement('td'); cell.textContent=value; row.append(cell);
    }
    const cell=document.createElement('td');
    if (!employee.is_owner) {
      const edit=document.createElement('button'); edit.type='button'; edit.className='secondary'; edit.textContent='बदलें'; edit.addEventListener('click',()=>editEmployee(employee));
      const permissions=document.createElement('button'); permissions.type='button'; permissions.className='secondary'; permissions.textContent='अनुमतियाँ'; permissions.addEventListener('click',()=>openPermissions(employee));
      cell.append(edit,permissions);
    } else cell.textContent='खाता मालिक';
    row.append(cell); rows.append(row);
  }
}
async function refresh() {
  try { await request('/api/auth/me'); employees=await request('/api/employees'); render(); setStatus('कर्मचारी और उनकी भूमिकाएँ आपके फ़ार्म में सुरक्षित हैं।','success'); }
  catch(error) { employees=[]; render(); setStatus(error.message==='Please sign in'?'कर्मचारी देखने के लिए पहले डैशबोर्ड से साइन इन करें।':`कर्मचारी लोड नहीं हुए। ${error.message}`,'error'); }
}
function resetForm() {
  form.reset(); byId('employeeId').value=''; byId('employeeJoined').value=today(); byId('employeeRole').value='DATA_ENTRY_OPERATOR'; byId('employeeState').value='ACTIVE'; byId('employeeDailyWage').value='0';
  byId('employeeFormTitle').textContent='नया कर्मचारी जोड़ें'; byId('saveEmployee').textContent='कर्मचारी सेव करें'; byId('cancelEmployeeEdit').hidden=true;
  byId('disableLoginLabel').hidden=true; byId('disableEmployeeLogin').checked=false;
}
function editEmployee(employee) {
  byId('employeeId').value=employee.id; byId('employeeName').value=employee.name; byId('employeeMobile').value=employee.mobile;
  byId('employeeRole').value=employee.role; byId('employeeJoined').value=employee.joined_on; byId('employeeState').value=employee.status; byId('employeeDailyWage').value=(Number(employee.daily_wage_rate_paise||0)/100).toFixed(2);
  byId('employeeEmail').value=employee.login_email||''; byId('employeePassword').value=''; byId('employeeFormTitle').textContent='कर्मचारी की जानकारी बदलें';
  byId('saveEmployee').textContent='बदलाव सेव करें'; byId('cancelEmployeeEdit').hidden=false; byId('disableLoginLabel').hidden=!employee.login_email;
  form.scrollIntoView({behavior:'smooth',block:'center'});
}
form.addEventListener('submit',async event=>{
  event.preventDefault(); const id=byId('employeeId').value;
  const body={name:byId('employeeName').value.trim(),mobile:byId('employeeMobile').value.trim(),role:byId('employeeRole').value,joined_on:byId('employeeJoined').value,status:byId('employeeState').value,daily_wage_rate:Number(byId('employeeDailyWage').value||0)};
  const loginEmail=byId('employeeEmail').value.trim(),password=byId('employeePassword').value;
  if(byId('disableEmployeeLogin').checked){body.login_email='';body.password='';}
  else if(password||(!id&&loginEmail)){body.login_email=loginEmail;body.password=password;}
  try{await request(id?`/api/employees/${encodeURIComponent(id)}`:'/api/employees',{method:id?'PUT':'POST',body:JSON.stringify(body)});resetForm();await refresh();}
  catch(error){setStatus(`सेव नहीं हुआ। जानकारी सुरक्षित है; फिर कोशिश करें। ${error.message}`,'error');}
});
function openPermissions(employee) {
  permissionEmployeeId=employee.id; byId('permissionEmployeeName').textContent=`${employee.name} · ${roleName[employee.role]||employee.role}`;
  const body=byId('permissionRows'); body.replaceChildren();
  for(const module of modules){
    const row=document.createElement('tr'),label=document.createElement('td');label.textContent=moduleName[module];row.append(label);
    for(const key of ['view','create','edit','approve','delete']){const cell=document.createElement('td'),input=document.createElement('input');input.type='checkbox';input.dataset.module=module;input.dataset.permission=key;input.checked=Boolean(employee.permissions?.[module]?.[key]);input.setAttribute('aria-label',`${moduleName[module]}: ${key}`);cell.append(input);row.append(cell);}
    body.append(row);
  }
  byId('permissionPanel').hidden=false;byId('permissionPanel').scrollIntoView({behavior:'smooth',block:'center'});
}
byId('savePermissions').addEventListener('click',async()=>{
  const permissions=modules.map(module=>{const item={module};for(const key of ['view','create','edit','approve','delete'])item[key]=byId('permissionRows').querySelector(`[data-module="${module}"][data-permission="${key}"]`).checked;return item;});
  try{await request(`/api/employees/${encodeURIComponent(permissionEmployeeId)}/permissions`,{method:'PUT',body:JSON.stringify({permissions})});await refresh();const employee=employees.find(item=>item.id===permissionEmployeeId);if(employee)openPermissions(employee);setStatus('अनुमतियाँ सेव हो गईं।','success');}
  catch(error){setStatus(`अनुमतियाँ सेव नहीं हुईं। ${error.message}`,'error');}
});
byId('cancelEmployeeEdit').addEventListener('click',resetForm);
byId('cancelPermissions').addEventListener('click',()=>{byId('permissionPanel').hidden=true;permissionEmployeeId=null;});
byId('employeeJoined').value=today();refresh();
