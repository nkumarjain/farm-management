document.addEventListener('DOMContentLoaded', () => {
  const select = document.getElementById('reportType');
  if (!select || select.querySelector('optgroup')) return;
  const groups = [
    ['Purchase & Sales', ['PURCHASE_REGISTER', 'SALES_REGISTER']],
    ['Payments & Receipts', ['PAYMENT_REGISTER', 'RECEIPT_REGISTER']],
    ['Party Outstanding & Ledgers', ['VENDOR_OUTSTANDING', 'CUSTOMER_OUTSTANDING']],
    ['Accounting Reports', ['TRIAL_BALANCE', 'PROFIT_LOSS', 'BALANCE_SHEET']],
    ['Crop-wise Reports', ['CROP_PROFITABILITY']],
    ['Cash & Bank', ['CASH_BANK_BOOK']],
    ['Employee-wise Entry Report', ['EMPLOYEE_ENTRIES']]
  ];
  const options = [...select.options];
  select.replaceChildren();
  for (const [label, values] of groups) {
    const group = document.createElement('optgroup');
    group.label = label;
    for (const value of values) {
      const option = options.find(item => item.value === value);
      if (option) group.append(option);
    }
    select.append(group);
  }
});
