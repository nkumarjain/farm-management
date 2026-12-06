const formatMoney = value => '₹' + new Intl.NumberFormat('en-IN',{maximumFractionDigits:2}).format(value);
function summarize(records) { return records.reduce((totals,record)=>{totals[record.type]+=Number(record.amount);return totals;},{income:0,expense:0}); }
function filterRecords(records,filters) { return records.filter(record=>(!filters.crop||record.crop===filters.crop)&&(!filters.category||(record.category||'अन्य')===filters.category)&&(!filters.from||record.date>=filters.from)&&(!filters.to||record.date<=filters.to)); }
function makeCsv(records) { const quote=value=>'"'+String(value).replace(/"/g,'""')+'"';const rows=records.map(r=>[r.date,r.type==='income'?'आमदनी':'खर्च',r.category||'अन्य',r.crop,r.party||'',r.description,r.amount].map(quote).join(','));return ['तारीख,प्रकार,श्रेणी,फसल / विभाग,दिया / प्राप्त किया,विवरण,राशि',...rows].join('\r\n'); }
window.FarmLedger={filterRecords,formatMoney,makeCsv,summarize};
