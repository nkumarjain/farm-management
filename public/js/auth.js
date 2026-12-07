(() => {
  const main = document.querySelector('main');
  if (!main) return;
  const cards = main.querySelector('.cards');
  if (cards) {
    const link = document.createElement('a'); link.className = 'card card-active'; link.href = 'parties.html';
    const icon = document.createElement('span'); icon.className = 'card-icon'; icon.textContent = '👥';
    const label = document.createElement('span'), title = document.createElement('strong'), detail = document.createElement('small');
    title.textContent = 'ग्राहक और विक्रेता'; detail.textContent = 'अपनी पार्टियों की सूची बनाएँ'; label.append(title, detail);
    const arrow = document.createElement('span'); arrow.className = 'card-arrow'; arrow.textContent = '↗';
    link.append(icon, label, arrow); cards.append(link);
    const accountLink = document.createElement('a'); accountLink.className = 'card card-active'; accountLink.href = 'accounts.html';
    const accountIcon = document.createElement('span'); accountIcon.className = 'card-icon'; accountIcon.textContent = '📒';
    const accountLabel = document.createElement('span'), accountTitle = document.createElement('strong'), accountDetail = document.createElement('small');
    accountTitle.textContent = 'खातों की सूची'; accountDetail.textContent = 'फ़ार्म के खाते देखें और जोड़ें'; accountLabel.append(accountTitle, accountDetail);
    const accountArrow = document.createElement('span'); accountArrow.className = 'card-arrow'; accountArrow.textContent = '↗';
    accountLink.append(accountIcon, accountLabel, accountArrow); cards.append(accountLink);
    const cropLink = document.createElement('a'); cropLink.className = 'card card-active'; cropLink.href = 'crops.html';
    const cropIcon = document.createElement('span'); cropIcon.className = 'card-icon'; cropIcon.textContent = '🌾';
    const cropLabel = document.createElement('span'), cropTitle = document.createElement('strong'), cropDetail = document.createElement('small');
    cropTitle.textContent = 'फसल और विभाग'; cropDetail.textContent = 'अपने फ़ार्म की सूची बनाएँ'; cropLabel.append(cropTitle, cropDetail);
    const cropArrow = document.createElement('span'); cropArrow.className = 'card-arrow'; cropArrow.textContent = '↗';
    cropLink.append(cropIcon, cropLabel, cropArrow); cards.append(cropLink);
    const employeeLink = document.createElement('a'); employeeLink.className = 'card card-active'; employeeLink.href = 'employees.html';
    const employeeIcon = document.createElement('span'); employeeIcon.className = 'card-icon'; employeeIcon.textContent = '👩‍🌾';
    const employeeLabel = document.createElement('span'), employeeTitle = document.createElement('strong'), employeeDetail = document.createElement('small');
    employeeTitle.textContent = 'कर्मचारी'; employeeDetail.textContent = 'भूमिका और अनुमतियाँ तय करें'; employeeLabel.append(employeeTitle, employeeDetail);
    const employeeArrow = document.createElement('span'); employeeArrow.className = 'card-arrow'; employeeArrow.textContent = '↗';
    employeeLink.append(employeeIcon, employeeLabel, employeeArrow); cards.append(employeeLink);
    const reportLink = document.createElement('a'); reportLink.className = 'card card-active'; reportLink.href = 'reports.html';
    const reportIcon = document.createElement('span'); reportIcon.className = 'card-icon'; reportIcon.textContent = '📊';
    const reportLabel = document.createElement('span'), reportTitle = document.createElement('strong'), reportDetail = document.createElement('small');
    reportTitle.textContent = 'रिपोर्ट और बही'; reportDetail.textContent = 'बकाया और खातों का सार देखें'; reportLabel.append(reportTitle, reportDetail);
    const reportArrow = document.createElement('span'); reportArrow.className = 'card-arrow'; reportArrow.textContent = '↗';
    reportLink.append(reportIcon, reportLabel, reportArrow); cards.append(reportLink);
    const actions = [
      ['PURCHASE','🧺','खरीद','विक्रेता से सामान और खर्च दर्ज करें','vouchers.html?type=PURCHASE'],
      ['SALES','🌾','बिक्री','ग्राहक को हुई बिक्री दर्ज करें','vouchers.html?type=SALES'],
      ['PAYMENT','💸','भुगतान','विक्रेता को भुगतान और बिल का मिलान','settlements.html?type=PAYMENT'],
      ['RECEIPT','💰','प्राप्ति','ग्राहक से रकम और बिल का मिलान','settlements.html?type=RECEIPT']
    ];
    for (const [module,emoji,titleText,detailText,href] of actions.reverse()) {
      const card = document.createElement(href ? 'a' : 'article'); card.className = 'card' + (href ? ' card-active' : '');
      if (href) card.href = href;
      const icon = document.createElement('span'); icon.className = 'card-icon'; icon.textContent = emoji;
      const label = document.createElement('span'), title = document.createElement('strong'), detail = document.createElement('small');
      title.textContent=titleText; detail.textContent=detailText; label.append(title,detail); card.append(icon,label);
      const marker=document.createElement('span'); marker.className='card-arrow'; marker.textContent='↗'; card.append(marker);
      cards.insertBefore(card,cards.firstChild);
    }
  }
  const panel = document.createElement('section');
  panel.className = 'panel account-panel';
  panel.setAttribute('aria-labelledby', 'accountTitle');
  panel.innerHTML = '<p class="eyebrow">SECURE FARM ACCOUNT</p><h2 id="accountTitle">Farmer account</h2><p id="accountMessage" class="status-message" role="status" aria-live="polite">Checking your session…</p><div id="accountForms"><form id="loginForm" class="account-form"><h3>Sign in</h3><label>Email<input name="email" type="email" maxlength="254" autocomplete="username" required></label><label>Password<input name="password" type="password" minlength="12" maxlength="128" autocomplete="current-password" required></label><button type="submit">Sign in</button></form><details><summary>Create a farmer account</summary><form id="registerForm" class="account-form"><label>Name<input name="name" minlength="2" maxlength="100" autocomplete="name" required></label><label>Email<input name="email" type="email" maxlength="254" autocomplete="email" required></label><label>Password (at least 12 characters)<input name="password" type="password" minlength="12" maxlength="128" autocomplete="new-password" required></label><button type="submit">Create account</button></form></details></div><button id="importButton" type="button" class="secondary" hidden>Import old browser records into this account</button><button id="logoutButton" type="button" class="secondary" hidden>Sign out</button>';
  main.prepend(panel);
  const message = panel.querySelector('#accountMessage'), forms = panel.querySelector('#accountForms'), logout = panel.querySelector('#logoutButton'), importButton = panel.querySelector('#importButton');
  async function call(path, data) {
    const result = await fetch(path, { method: data ? 'POST' : 'GET', credentials: 'same-origin', headers: data ? { 'Content-Type': 'application/json' } : {}, body: data ? JSON.stringify(data) : undefined });
    const payload = result.status === 204 ? {} : await result.json();
    if (!result.ok) throw new Error(payload.error || 'Request failed');
    return payload;
  }
  function setAccount(farmer, employee, permissions = {}) {
    const owner = employee?.role === 'OWNER_ADMIN';
    message.textContent = owner ? 'Signed in as ' + farmer.name + ' (' + farmer.email + '). Your records are private to this account.' : 'Signed in as ' + (employee?.name || 'employee') + ' for ' + farmer.name + '.';
    message.className = 'status-message success'; forms.hidden = true; logout.hidden = false;
    importButton.hidden = !owner || !window.FarmRecords?.loadLegacyForImport().length;
    for (const [selector,module] of [['a[href="parties.html"]','PARTIES'],['a[href="accounts.html"]','ACCOUNTS'],['a[href="crops.html"]','CROPS'],['a[href="employees.html"]','EMPLOYEES']]) {
      const link = document.querySelector(selector); if (link) link.hidden = !owner && !permissions[module]?.view;
    }
    for (const link of document.querySelectorAll('a[href="reports.html"]')) link.hidden = !permissions.REPORTS?.view;
    for (const module of ['PURCHASE','SALES']) { const link=document.querySelector(`a[href="vouchers.html?type=${module}"]`); if(link) link.hidden=!permissions[module]?.view; }
    for (const module of ['PAYMENT','RECEIPT']) { const link=document.querySelector(`a[href="settlements.html?type=${module}"]`); if(link) link.hidden=!permissions[module]?.view; }
    document.querySelectorAll('a[href="ledger.html"]').forEach(link => { if (!owner) link.hidden = true; else link.removeAttribute('aria-disabled'); });
  }
  async function submit(event, route) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try { const result = await call(route, data); setAccount(result.farmer, result.employee, result.permissions); event.currentTarget.reset(); }
    catch (e) { message.textContent = e.message; message.className = 'status-message error'; }
  }
  panel.querySelector('#loginForm').addEventListener('submit', e => submit(e, '/api/auth/login'));
  panel.querySelector('#registerForm').addEventListener('submit', e => submit(e, '/api/auth/register'));
  logout.addEventListener('click', async () => {
    try { await call('/api/auth/logout', {}); message.textContent = 'You are signed out. Sign in to view your records.'; message.className = 'status-message'; forms.hidden = false; logout.hidden = true; }
    catch (e) { message.textContent = e.message; message.className = 'status-message error'; }
  });
  importButton.addEventListener('click', async () => {
    const old = window.FarmRecords?.loadLegacyForImport() || [];
    if (!old.length) { importButton.hidden = true; return; }
    if (!confirm('Import ' + old.length + ' old browser record(s) into this signed-in farmer account? The old browser copy will be kept.')) return;
    importButton.disabled = true;
    try {
      for (const record of old) await call('/api/transactions', record);
      message.textContent = 'Imported ' + old.length + ' record(s). The old browser copy was kept.';
      message.className = 'status-message success'; importButton.hidden = true;
    } catch (e) { message.textContent = 'Import stopped: ' + e.message + '. Some earlier records may already have imported; check the ledger before retrying.'; message.className = 'status-message error'; }
    finally { importButton.disabled = false; }
  });
  call('/api/auth/me').then(result => setAccount(result.farmer, result.employee, result.permissions)).catch(() => {
    message.textContent = 'Sign in or create an account to use the farm ledger. Records are stored in D1 under your account.';
    message.className = 'status-message'; forms.hidden = false;
  });
})();
