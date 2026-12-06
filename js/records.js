// One-time legacy import source. Keep the original key to preserve existing records.
const STORAGE_KEY = 'farm-management-ledger-v1';
function loadRecords() {
  try {
    const records=JSON.parse(localStorage.getItem(STORAGE_KEY)||'[]');
    if(!Array.isArray(records))return [];
    return records.filter(r=>r&&typeof r.id==='string'&&['income','expense'].includes(r.type)&&Number.isFinite(Number(r.amount)))
      .map(r=>({id:r.id,date:r.date,type:r.type,amount:Number(r.amount),category:r.category||'अन्य',crop:r.crop||'अन्य',party:r.party||'',description:r.description||r.notes||'पुराना रिकॉर्ड'}));
  } catch(error) { console.error('Could not load farm records',error);return []; }
}

window.FarmRecords={loadRecords};
