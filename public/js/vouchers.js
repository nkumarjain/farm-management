const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const type = params.get('type') === 'SALES' ? 'SALES' : 'PURCHASE';
const isPurchase = type === 'PURCHASE';
let parties = [], crops = [], accounts = [], products = [], units = [], canApprove = false;
let pendingSubmissionKey = '';

function message(text, kind = '') {
  $('voucherStatus').textContent = text;
  $('voucherStatus').className = `status-message ${kind}`;
}

async function request(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    credentials: 'same-origin',
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) },
  });
  const data = response.status === 204 ? null : await response.json();
  if (!response.ok) throw Error(data?.error || `अनुरोध विफल (${response.status})`);
  return data;
}

const money = (paise) => new Intl.NumberFormat('hi-IN', { style: 'currency', currency: 'INR' }).format((paise || 0) / 100);
const localToday = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

function updateTotals() {
  let total = 0;
  for (const row of $('itemRows').children) {
    const quantity = Number(row.querySelector('.item-quantity').value);
    const rate = Number(row.querySelector('.item-rate').value);
    const line = Number.isFinite(quantity * rate) ? Math.round(quantity * rate * 100) : 0;
    total += line;
    row.querySelector('.line-total').textContent = money(line);
  }
  const settled = Math.round(Number($('amountSettled').value || 0) * 100);
  $('grandTotal').textContent = money(total);
  $('balanceText').textContent = `बाकी: ${money(Math.max(0, total - settled))}`;
  $('amountSettled').max = (total / 100).toFixed(2);
}

function makeItem() {
  const row = document.createElement('tr');
  row.className = 'voucher-item';
  const productList = document.createElement('datalist');
  productList.id = `products-${crypto.randomUUID()}`;
  for (const product of products) {
    const option = document.createElement('option');
    option.value = product.name;
    option.label = `${product.default_unit_name} · ${money(isPurchase ? product.default_purchase_rate_paise : product.default_selling_rate_paise)}`;
    productList.append(option);
  }
  const unitList = document.createElement('datalist');
  unitList.id = `units-${crypto.randomUUID()}`;
  for (const unit of units.filter((item) => item.status === 'ACTIVE')) {
    const option = document.createElement('option');
    option.value = unit.symbol;
    option.label = unit.name;
    unitList.append(option);
  }

  const unitControl = isPurchase ? '<input class="item-unit" maxlength="24" value="किलो" aria-label="इकाई" required><datalist class="unit-options"></datalist>' : '<select class="item-unit" aria-label="इकाई" required></select>';
  row.innerHTML = `<td><input class="item-description" maxlength="240" aria-label="सामान" required><datalist class="product-options"></datalist></td><td><input class="item-quantity" type="number" inputmode="decimal" min="0.001" step="0.001" value="1" aria-label="मात्रा" required></td><td>${unitControl}</td><td><input class="item-rate" type="number" inputmode="decimal" min="0.01" step="0.01" aria-label="भाव रुपये" required></td><td class="account-cell"></td><td class="line-total">₹0.00</td><td><button class="secondary remove-item" type="button" aria-label="सामान हटाएँ">हटाएँ</button></td>`;
  const labels = ['सामान', 'मात्रा', 'इकाई', 'भाव (₹)', 'खर्च खाता', 'रकम', 'कार्रवाई'];
  [...row.children].forEach((cell, index) => { cell.dataset.label = labels[index]; });

  const description = row.querySelector('.item-description');
  const options = row.querySelector('.product-options');
  options.id = productList.id;
  options.replaceChildren(...productList.children);
  description.setAttribute('list', options.id);
  const unitInput = row.querySelector('.item-unit');
  const unitOptions = row.querySelector('.unit-options');
  if (isPurchase) {
    unitOptions.id = unitList.id;
    unitOptions.replaceChildren(...unitList.children);
    unitInput.setAttribute('list', unitOptions.id);
  } else {
    for (const unit of units.filter((item) => item.status === 'ACTIVE')) unitInput.add(new Option(unit.name, unit.symbol));
  }
  description.addEventListener('input', () => {
    const product = products.find((item) => item.name.toLocaleLowerCase() === description.value.trim().toLocaleLowerCase());
    if (!product) { delete description.dataset.productId; return; }
    description.dataset.productId = product.id;
    if (isPurchase) unitInput.value = product.default_unit_symbol;
    else {
      unitInput.replaceChildren(...units.filter((unit) => unit.status === 'ACTIVE' && unit.unit_kind === product.default_unit_kind).map((unit) => new Option(unit.name, unit.symbol)));
      unitInput.value = product.default_unit_symbol;
    }
    row.querySelector('.item-rate').value = ((isPurchase ? product.default_purchase_rate_paise : product.default_selling_rate_paise) / 100).toFixed(2);
    updateTotals();
  });

  const accountCell = row.querySelector('.account-cell');
  if (isPurchase) {
    const select = document.createElement('select');
    select.className = 'item-account';
    select.setAttribute('aria-label', 'खर्च खाता');
    for (const account of accounts.filter((item) => item.account_type === 'EXPENSE' && item.status === 'ACTIVE')) {
      const option = document.createElement('option');
      option.value = account.id;
      option.textContent = account.name;
      if (account.system_key === 'OTHER_EXPENSE') option.selected = true;
      select.append(option);
    }
    accountCell.append(select);
  } else {
    accountCell.textContent = 'फ़सल बिक्री';
  }

  row.querySelectorAll('input').forEach((input) => input.addEventListener('input', updateTotals));
  row.querySelector('.remove-item').addEventListener('click', () => {
    if ($('itemRows').children.length > 1) row.remove();
    updateTotals();
  });
  $('itemRows').append(row);
  updateTotals();
}

function render(rows) {
  const body = $('voucherRows');
  const head = body.closest('table').querySelector('thead tr');
  body.replaceChildren();
  $('voucherEmpty').hidden = rows.length > 0;
  if (head.children.length === 5) {
    for (const title of ['स्थिति', 'कार्रवाई']) {
      const th = document.createElement('th');
      th.textContent = title;
      head.append(th);
    }
  }
  for (const voucher of rows) {
    const tr = document.createElement('tr');
    for (const value of [new Date(`${voucher.transaction_date}T00:00:00`).toLocaleDateString('hi-IN'), voucher.transaction_number, voucher.party_name || '—', money(voucher.total_paise), voucher.created_by_employee_name, voucher.status === 'CANCELLED' ? 'रद्द' : 'पोस्ट किया गया']) {
      const td = document.createElement('td');
      td.textContent = value;
      tr.append(td);
    }
    const action = document.createElement('td');
    if (voucher.status === 'POSTED' && canApprove) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'secondary';
      button.textContent = 'रद्द / उलटें';
      button.addEventListener('click', async () => {
        const reason = prompt('इस वाउचर को उलटने का कारण लिखें:');
        if (reason === null) return;
        try {
          await request(`/api/transactions/${encodeURIComponent(voucher.id)}/reverse`, { method: 'POST', body: JSON.stringify({ reason }) });
          message('वाउचर उलटकर रद्द किया गया।', 'success');
          render(await request(`/api/vouchers?type=${type}`));
        } catch (error) {
          message(`रद्द नहीं हुआ। ${error.message}`, 'error');
        }
      });
      action.append(button);
    } else if (voucher.status === 'CANCELLED') {
      action.textContent = `उलट प्रविष्टि: ${voucher.reversal_number || '—'}`;
    }
    tr.append(action);
    body.append(tr);
  }
}

async function refresh() {
  try {
    const me = await request('/api/auth/me');
    canApprove = Boolean(me.permissions?.[type]?.approve);
    [parties, crops, accounts, products, units] = await Promise.all([
      request(`/api/parties?type=${isPurchase ? 'VENDOR' : 'CUSTOMER'}&status=ACTIVE`),
      request('/api/crops?status=ACTIVE'), isPurchase ? request('/api/accounts') : Promise.resolve([]),
      request('/api/products?status=ACTIVE'), request('/api/units?status=ACTIVE'),
    ]);
    $('productHelp').hidden = products.length > 0;
    $('productHelp').replaceChildren(document.createTextNode('उत्पाद सूची खाली है। '));
    if (!products.length && (me.permissions?.CROPS?.create || me.permissions?.CROPS?.edit)) {
      const link = document.createElement('a');
      link.href = 'products.html';
      link.textContent = 'उत्पाद जोड़ें।';
      $('productHelp').append(link);
    } else if (!products.length) $('productHelp').append('फ़ार्म मालिक से उत्पाद जोड़ने को कहें।');
    const crop = $('voucherCrop');
    for (const item of crops) crop.add(new Option(item.name, item.id));
    makeItem();
    render(await request(`/api/vouchers?type=${type}`));
    message('रिकॉर्ड सर्वर से लोड हुए।', 'success');
  } catch (error) {
    message(`रिकॉर्ड नहीं खुले। ${error.message}`, 'error');
  }
}

document.addEventListener('DOMContentLoaded', () => {
  document.body.classList.toggle('sales-entry', !isPurchase);
  $('pageTitle').textContent = isPurchase ? 'खरीद' : 'बिक्री';
  $('formTitle').textContent = isPurchase ? 'नई खरीद दर्ज करें' : 'नई बिक्री दर्ज करें';
  $('formEyebrow').textContent = isPurchase ? 'खरीद वाउचर' : 'बिक्री वाउचर';
  $('registerTitle').textContent = isPurchase ? 'खरीद रजिस्टर' : 'बिक्री रजिस्टर';
  $('partyLabel').firstChild.textContent = isPurchase ? 'विक्रेता' : 'ग्राहक';
  $('voucherPartySearch').placeholder = isPurchase ? 'नाम लिखकर विक्रेता चुनें' : 'नाम लिखकर ग्राहक चुनें';
  $('settledLabel').firstChild.textContent = isPurchase ? 'तुरंत भुगतान (₹)' : 'तुरंत प्राप्ति (₹)';
  $('accountHeading').textContent = 'खर्च खाता';
  $('voucherDate').value = localToday();
  $('addItem').addEventListener('click', makeItem);
  $('amountSettled').addEventListener('input', updateTotals);
  $('voucherPartySearch').addEventListener('input', () => {
    const query = $('voucherPartySearch').value.trim().toLocaleLowerCase();
    $('voucherParty').value = '';
    const host = $('partyOptions');
    host.replaceChildren();
    const matches = parties.filter((party) => !query || party.name.toLocaleLowerCase().includes(query) || (party.mobile || '').toLocaleLowerCase().includes(query)).slice(0, 8);
    for (const party of matches) {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'voucher-party-option';
      option.setAttribute('role', 'option');
      option.textContent = `${party.name}${party.mobile ? ` · ${party.mobile}` : ''}`;
      option.addEventListener('click', () => {
        $('voucherPartySearch').value = party.name;
        $('voucherParty').value = party.id;
        host.hidden = true;
      });
      host.append(option);
    }
    host.hidden = matches.length === 0;
  });
  $('voucherPartySearch').addEventListener('focus', () => { if ($('voucherPartySearch').value) $('voucherPartySearch').dispatchEvent(new Event('input')); });
  $('voucherPartySearch').addEventListener('blur', () => setTimeout(() => { $('partyOptions').hidden = true; }, 140));
  refresh();

  $('voucherForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!$('voucherParty').value) {
      message(isPurchase ? 'सूची से विक्रेता चुनें।' : 'सूची से ग्राहक चुनें।', 'error');
      $('voucherPartySearch').focus();
      return;
    }
    const rows = [...$('itemRows').children];
    if (!isPurchase && rows.some((row) => !row.querySelector('.item-description').dataset.productId)) {
      message('हर पंक्ति में उत्पाद सूची से चुनें। नया उत्पाद पहले उत्पाद सूची में जोड़ें।', 'error');
      rows.find((row) => !row.querySelector('.item-description').dataset.productId)?.querySelector('.item-description').focus();
      return;
    }
    const items = rows.map((row) => ({
      description: row.querySelector('.item-description').value.trim(),
      product_id: row.querySelector('.item-description').dataset.productId || null,
      quantity: Number(row.querySelector('.item-quantity').value),
      unit: row.querySelector('.item-unit').value.trim(),
      rate: Number(row.querySelector('.item-rate').value),
      ...(isPurchase ? { account_id: row.querySelector('.item-account')?.value } : {}),
    }));
    const body = {
      transaction_type: type,
      transaction_date: $('voucherDate').value,
      party_id: $('voucherParty').value,
      crop_department_id: $('voucherCrop').value || null,
      reference_number: $('voucherReference').value.trim(),
      description: $('voucherDescription').value.trim(),
      amount_settled: Number($('amountSettled').value || 0),
      items,
    };
    if (!pendingSubmissionKey) pendingSubmissionKey = crypto.randomUUID();
    body.idempotency_key = pendingSubmissionKey;
    $('saveVoucher').disabled = true;
    let saved;
    try {
      saved = await request('/api/vouchers', { method: 'POST', body: JSON.stringify(body) });
    } catch (error) {
      message(`सेव नहीं हुआ; भरी जानकारी बनी हुई है। ${error.message}`, 'error');
      $('saveVoucher').disabled = false;
      return;
    }
    pendingSubmissionKey = '';
    message(`वाउचर ${saved.transaction_number} सेव हुआ। बाकी ${money(saved.balance_paise)}।`, 'success');
    const invoiceLink = document.createElement('a');
    invoiceLink.className = 'button sales-saved-invoice';
    invoiceLink.href = `sales-invoice.html?id=${encodeURIComponent(saved.id)}`;
    invoiceLink.textContent = 'बिल देखें';
    const newSale = document.createElement('button');
    newSale.type = 'button';
    newSale.className = 'secondary';
    newSale.textContent = 'नई बिक्री';
    newSale.addEventListener('click', () => $('voucherPartySearch').focus());
    $('voucherStatus').append(' ', invoiceLink, ' ', newSale);
    event.target.reset();
    $('voucherDate').value = localToday();
    $('voucherParty').value = '';
    $('amountSettled').value = '0';
    $('itemRows').replaceChildren();
    makeItem();
    try { render(await request(`/api/vouchers?type=${type}`)); } catch (error) { console.warn('Saved voucher; register refresh failed', error); }
    $('saveVoucher').disabled = false;
  });
});
