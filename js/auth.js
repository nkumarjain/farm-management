(() => {
  const main = document.querySelector('main');
  if (!main) return;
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
  function setAccount(farmer) {
    message.textContent = 'Signed in as ' + farmer.name + ' (' + farmer.email + '). Your records are private to this account.';
    message.className = 'status-message success'; forms.hidden = true; logout.hidden = false;
    importButton.hidden = !window.FarmRecords?.loadLegacyForImport().length;
    document.querySelectorAll('a[href="ledger.html"]').forEach(link => link.removeAttribute('aria-disabled'));
  }
  async function submit(event, route) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try { const result = await call(route, data); setAccount(result.farmer); event.currentTarget.reset(); }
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
  call('/api/auth/me').then(result => setAccount(result.farmer)).catch(() => {
    message.textContent = 'Sign in or create an account to use the farm ledger. Records are stored in D1 under your account.';
    message.className = 'status-message'; forms.hidden = false;
  });
})();
