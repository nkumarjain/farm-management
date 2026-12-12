(() => {
  const header = document.querySelector('body > .site-header');
  const main = document.querySelector('body > main');
  if (!header || !main) return;

  const links = [
    ['dashboard.html', 'Dashboard', '⌂', 'DASHBOARD'],
    ['vouchers.html?type=PURCHASE', 'Purchase · खरीद', '↓', 'PURCHASE'],
    ['sales.html', 'Sales · बिक्री', '↑', 'SALES'],
    ['settlements.html?type=PAYMENT', 'Payment · भुगतान', '↗', 'PAYMENT'],
    ['settlements.html?type=RECEIPT', 'Receipt · प्राप्ति', '↙', 'RECEIPT'],
    ['attendance.html', 'Attendance · हाजिरी', '✓', 'ATTENDANCE'],
    ['milk.html', 'Milk Delivery · दूध', '◉', 'SALES'],
    ['products.html', 'Products · उत्पाद', '▦', 'CROPS'],
    ['parties.html', 'Parties', '◎', 'PARTIES'],
    ['employees.html', 'Employees', '♙', 'EMPLOYEES'],
    ['reports.html', 'Reports', '▤', 'REPORTS'],
    ['accounts.html', 'Settings', '⚙', 'ACCOUNTS']
  ];
  const path = location.pathname.split('/').pop() || 'dashboard.html';
  const currentType = new URLSearchParams(location.search).get('type');
  const shell = document.createElement('div');
  shell.className = 'app-shell';
  const sidebar = document.createElement('aside');
  sidebar.className = 'app-sidebar';
  sidebar.innerHTML = '<a class="app-brand" href="dashboard.html"><span class="app-brand-mark">✳</span><span><strong>Farm Management</strong><small>खेती का आसान हिसाब</small></span></a>';
  const nav = document.createElement('div');
  nav.className = 'app-nav';
  const menu = document.createElement('details');
  menu.className = 'app-mobile-menu';
  const mobileQuery = window.matchMedia('(max-width: 650px)');
  menu.open = !mobileQuery.matches;
  const menuSummary = document.createElement('summary');
  menuSummary.textContent = 'मेनू';
  menu.append(menuSummary);
  const primaryNav=document.createElement('nav');primaryNav.className='app-nav-primary';primaryNav.setAttribute('aria-label','Main actions');
  const more=document.createElement('details');more.className='app-more';more.innerHTML='<summary>More options</summary>';
  const secondaryNav=document.createElement('nav');secondaryNav.className='app-nav-secondary';secondaryNav.setAttribute('aria-label','Farm management');more.append(secondaryNav);
  for (const [index, [href, label, icon, module]] of links.entries()) {
    const a = document.createElement('a');
    a.href = href;
    a.dataset.module = module;
    a.className = 'app-nav-link';
    const isCurrent = href === path || (href.startsWith('vouchers') && path === 'vouchers.html' && currentType === module) || (href.startsWith('settlements') && path === 'settlements.html' && currentType === module);
    if (isCurrent) a.setAttribute('aria-current', 'page');
    a.innerHTML = `<span class="app-nav-icon" aria-hidden="true">${icon}</span><span>${label}</span>`;
    (index<7?primaryNav:secondaryNav).append(a);
  }
  nav.append(primaryNav,more);
  menu.append(nav);
  sidebar.append(menu);
  mobileQuery.addEventListener('change', event => { menu.open = !event.matches; });
  const workspace = document.createElement('div');
  workspace.className = 'app-workspace';
  const topbar = document.createElement('div');
  topbar.className = 'app-topbar';
  const heading = header.querySelector('h1');
  const title = document.createElement('div');
  title.className = 'app-page-heading';
  title.innerHTML = `<p class="app-top-eyebrow">FARM MANAGEMENT</p><h1 id="appPageTitle"></h1>`;
  title.querySelector('h1').textContent = heading?.textContent || 'Farm Management';
  const identity = document.createElement('div');
  identity.className = 'app-identity';
  identity.innerHTML = '<div class="app-identity-text"><strong id="appFarmName">Farm account</strong><span id="appEmployeeName">Loading account…</span></div><button class="secondary app-logout" id="appLogout" type="button">Log out</button>';
  topbar.append(title, identity);
  header.classList.add('app-original-header');
  workspace.append(topbar, header, main);
  shell.append(sidebar, workspace);
  document.body.insertBefore(shell, document.body.firstChild);
  workspace.insertBefore(header, main);
  if (heading && heading.id) new MutationObserver(() => { title.querySelector('h1').textContent = heading.textContent; }).observe(heading, { childList: true, characterData: true, subtree: true });

  const modules = {
    'vouchers.html?type=PURCHASE': 'PURCHASE', 'sales.html': 'SALES', 'sales-register.html': 'SALES', 'sales-invoice.html': 'SALES',
    'settlements.html?type=PAYMENT': 'PAYMENT', 'settlements.html?type=RECEIPT': 'RECEIPT',
    'attendance.html': 'ATTENDANCE', 'milk.html': 'SALES',
    'products.html': 'CROPS',
    'parties.html': 'PARTIES', 'employees.html': 'EMPLOYEES', 'reports.html': 'REPORTS', 'accounts.html': 'ACCOUNTS'
  };
  const permissionKey = value => value.split('?')[0] + (value.includes('PURCHASE') ? '?type=PURCHASE' : value.includes('SALES') ? '?type=SALES' : value.includes('PAYMENT') ? '?type=PAYMENT' : value.includes('RECEIPT') ? '?type=RECEIPT' : '');
  fetch('/api/auth/me', { credentials: 'same-origin' }).then(async response => {
    const data = await response.json();
    if (!response.ok) { location.replace('/views/auth.html?mode=login'); return; }
    document.getElementById('appFarmName').textContent = data.farmer?.name || 'Farm account';
    document.getElementById('appEmployeeName').textContent = data.employee?.name || data.farmer?.email || '';
    const owner = data.employee?.role === 'OWNER_ADMIN';
    for (const a of sidebar.querySelectorAll('a[data-module]')) {
      const key = a.dataset.module;
      if (key === 'DASHBOARD') continue;
      const href = a.getAttribute('href');
      const perm = data.permissions?.[key];
      const visible = owner || Boolean(perm?.view);
      a.hidden = !visible;
      const source = document.querySelector(`a[href="${href}"]`);
      if (source) source.hidden = !visible;
    }
    for (const [href, key] of Object.entries(modules)) {
      const permission = data.permissions?.[key];
      const visible = owner || Boolean(permission?.view);
      document.querySelectorAll(`a[href="${href}"]`).forEach(a => { a.hidden = !visible; });
    }
  }).catch(() => { document.getElementById('appEmployeeName').textContent = 'Account unavailable'; });

  document.getElementById('appLogout').addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
      if (!response.ok) throw new Error('Could not log out. Please try again.');
      location.replace('/views/auth.html?mode=login');
    } catch (error) { button.disabled = false; button.textContent = error.message; }
  });
})();
