// Local storage is read only when the farmer explicitly imports old prototype records.
// Ongoing record storage and all ledger operations use the authenticated Worker API.
window.FarmRecords = Object.freeze({
  loadLegacyForImport() {
    try {
      const records = JSON.parse(localStorage.getItem('farm-management-ledger-v1') || '[]');
      if (!Array.isArray(records)) return [];
      return records.filter(r => r && typeof r.id === 'string' && r.id.length > 0 && ['income','expense'].includes(r.type) && Number.isFinite(Number(r.amount)) && typeof r.date === 'string')
        .map(r => ({ legacy_id:String(r.id), date:r.date, type:r.type, amount:Number(r.amount), category:String(r.category || 'Other'), crop:String(r.crop || 'Other'), paid_by_or_received_by:String(r.party || ''), notes:String(r.description || r.notes || 'Imported old record') }));
    } catch { return []; }
  }
});
