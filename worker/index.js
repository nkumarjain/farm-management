const encoder = new TextEncoder();
const SESSION_SECONDS = 30 * 86400;
const PBKDF2_ITERATIONS = 310000;

function response(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers } });
}
function error(status, message) { return response({ error: message }, status); }
function cookie(token, age) { return "farm_session=" + token + "; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=" + age; }
function token() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
async function sha256(value) {
  const b = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}
function base64(bytes) { return btoa(String.fromCharCode(...new Uint8Array(bytes))); }
async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" }, key, 256);
  return base64(bits);
}
async function parseBody(request) {
  if (!request.headers.get("content-type")?.includes("application/json")) throw new Error("Expected application/json");
  const text = await request.text();
  if (text.length > 16384) throw new Error("Request body is too large");
  try { return JSON.parse(text); } catch { throw new Error("Invalid JSON request"); }
}
function validEmail(value) { return typeof value === "string" && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value); }
async function getFarmer(request, db) {
  const found = request.headers.get("Cookie")?.match(/(?:^|;\s*)farm_session=([^;]+)/);
  if (!found) return null;
  return await db.prepare("SELECT f.id,f.name,f.email,e.id AS employee_id,e.name AS employee_name,e.role,e.is_owner FROM sessions s JOIN farmers f ON f.id=s.farmer_id JOIN employees e ON e.id=s.employee_id AND e.farmer_id=f.id AND e.status='ACTIVE' WHERE s.token_hash=? AND s.expires_at>?").bind(await sha256(found[1]), new Date().toISOString()).first();
}
async function newSession(db, farmerId, employeeId) {
  const value = token(), expires = new Date(Date.now() + SESSION_SECONDS * 1000).toISOString();
  await db.prepare("INSERT INTO sessions(token_hash,farmer_id,employee_id,expires_at) VALUES(?,?,?,?)").bind(await sha256(value), farmerId, employeeId, expires).run();
  return value;
}
const fields = "id,date,type,amount_cents,category,crop,paid_by_or_received_by,notes,created_at,updated_at";
function cleanRow(row) { const { amount_cents, ...rest } = row; return { ...rest, id: String(row.id), amount: Number(amount_cents) / 100 }; }
function validateTransaction(x) {
  if (!x || typeof x !== "object") return "Invalid transaction";
  if (typeof x.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x.date) || Number.isNaN(Date.parse(x.date + "T00:00:00Z")) || new Date(x.date + "T00:00:00Z").toISOString().slice(0,10) !== x.date) return "date must be a valid YYYY-MM-DD date";
  if (x.type !== "income" && x.type !== "expense") return "type must be income or expense";
  if (!Number.isFinite(x.amount) || x.amount <= 0 || x.amount > 99999999999.99 || Math.abs(x.amount * 100 - Math.round(x.amount * 100)) > 0.00001) return "amount must be positive, have at most two decimal places, and be within range";
  for (const [key, max, required] of [["category",100,true],["crop",100,true],["paid_by_or_received_by",100,false],["notes",500,true]]) {
    if (typeof x[key] !== "string" || (required && !x[key].trim()) || x[key].trim().length > max) return key + " is required and must be at most " + max + " characters";
  }
  return null;
}
function validateParty(x) {
  if (!x || typeof x !== "object") return "Invalid party";
  if (typeof x.name !== "string" || !x.name.trim() || x.name.trim().length > 160) return "Name is required and must be at most 160 characters";
  if (x.mobile !== undefined && (typeof x.mobile !== "string" || x.mobile.trim().length > 30)) return "Mobile number must be at most 30 characters";
  if (x.address !== undefined && (typeof x.address !== "string" || x.address.trim().length > 500)) return "Address must be at most 500 characters";
  if (!['CUSTOMER','VENDOR','BOTH'].includes(x.party_type)) return "party_type must be CUSTOMER, VENDOR, or BOTH";
  if (x.status !== undefined && !['ACTIVE','INACTIVE'].includes(x.status)) return "status must be ACTIVE or INACTIVE";
  if (x.default_milk_rate !== undefined && (typeof x.default_milk_rate !== 'number' || !Number.isFinite(x.default_milk_rate) || x.default_milk_rate < 0 || x.default_milk_rate > 100000 || Math.abs(x.default_milk_rate * 100 - Math.round(x.default_milk_rate * 100)) > 0.00001)) return "default_milk_rate must be zero or a non-negative amount with at most two decimal places";
  return null;
}
function validateCropDepartment(x) {
  if (!x || typeof x !== "object") return "Invalid crop or department";
  if (typeof x.name !== "string" || !x.name.trim() || x.name.trim().length > 120) return "Name is required and must be at most 120 characters";
  if (!['CROP','DEPARTMENT'].includes(x.kind)) return "kind must be CROP or DEPARTMENT";
  if (x.status !== undefined && !['ACTIVE','INACTIVE'].includes(x.status)) return "status must be ACTIVE or INACTIVE";
  return null;
}
function validateProduct(x) {
  if (!x || typeof x !== 'object') return 'Invalid product';
  if (typeof x.name !== 'string' || !x.name.trim() || x.name.trim().length > 120) return 'Product name is required and must be at most 120 characters';
  if (!['MILK','VEGETABLE','FRUIT','GRAIN','FLOWER','OTHER'].includes(x.category)) return 'Choose a valid product category';
  if (!Number.isSafeInteger(Number(x.default_unit_id)) || Number(x.default_unit_id) < 1) return 'Choose a default unit';
  if (x.status !== undefined && !['ACTIVE','INACTIVE'].includes(x.status)) return 'Choose a valid product status';
  for (const key of ['default_purchase_rate','default_selling_rate']) if (x[key] !== undefined && (typeof x[key] !== 'number' || !Number.isFinite(x[key]) || x[key] < 0 || x[key] > 99999999999.99 || Math.abs(x[key]*100-Math.round(x[key]*100)) > 0.00001)) return 'Product rates must be zero or a positive amount with at most two decimal places';
  return null;
}
function validateFarmUnit(x) {
  if (!x || typeof x !== 'object') return 'Invalid unit';
  if (typeof x.name !== 'string' || !x.name.trim() || x.name.trim().length > 60) return 'Unit name is required and must be at most 60 characters';
  if (typeof x.symbol !== 'string' || !x.symbol.trim() || x.symbol.trim().length > 16) return 'Unit symbol is required and must be at most 16 characters';
  if (!['MASS','VOLUME','COUNT','PACKAGE','CUSTOM'].includes(x.unit_kind)) return 'Choose a valid unit type';
  for (const key of ['conversion_numerator','conversion_denominator']) if (!Number.isSafeInteger(x[key]) || x[key] < 1 || x[key] > 1000000000) return 'Unit conversion values must be positive whole numbers';
  if (x.status !== undefined && !['ACTIVE','INACTIVE'].includes(x.status)) return 'Choose a valid unit status';
  return null;
}
function validDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + "T00:00:00Z")) && new Date(value + "T00:00:00Z").toISOString().slice(0,10) === value;
}
function toPaise(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 99999999999.99) return null;
  const paise = Math.round(value * 100);
  return Math.abs(value * 100 - paise) < 0.00001 && Number.isSafeInteger(paise) ? paise : null;
}
function validVoucherItems(items) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 100) return "Add between 1 and 100 items";
  let total = 0;
  for (const item of items) {
    if (!item || typeof item.description !== 'string' || !item.description.trim() || item.description.trim().length > 240) return "Each item needs a description of at most 240 characters";
    if (typeof item.unit !== 'string' || !item.unit.trim() || item.unit.trim().length > 24) return "Each item needs a unit of at most 24 characters";
    if (typeof item.quantity !== 'number' || !Number.isFinite(item.quantity) || item.quantity <= 0 || item.quantity > 999999999 || Math.abs(item.quantity*1000-Math.round(item.quantity*1000)) > 0.00001) return "Quantity must be positive with at most three decimal places";
    const rate = toPaise(item.rate);
    if (rate === null) return "Rate must be positive and have at most two decimal places";
    const qty = Math.round(item.quantity*1000), line = Math.round(qty*rate/1000);
    if (!Number.isSafeInteger(line) || line < 1 || !Number.isSafeInteger(total+line)) return "Voucher total exceeds the allowed range";
    total += line;
  }
  return total > 0 ? null : "Voucher total must be positive";
}
function employeeActor(farmer) { return { id: String(farmer.employee_id), name: farmer.employee_name, role: farmer.role }; }
async function hasPermission(db, farmer, module, action) {
  const row = await db.prepare("SELECT can_" + action + " AS allowed FROM employee_permissions WHERE farmer_id=? AND employee_id=? AND module=?").bind(farmer.id,farmer.employee_id,module).first();
  return row?.allowed === 1;
}
const partyFields = "id,party_code,name,mobile,address,party_type,status,default_milk_rate_paise,created_at,updated_at";
const accountFields = "id,account_code,name,account_type,system_key,is_system,status,created_at,updated_at";
const cropFields = "id,code,name,kind,status,created_at,updated_at";
const farmProductFields = "id,product_code,name,category,default_unit_id,default_purchase_rate_paise,default_selling_rate_paise,status,created_at,updated_at";
const farmUnitFields = "id,unit_code,name,symbol,unit_kind,conversion_numerator,conversion_denominator,is_standard,status,created_at,updated_at";
const employeeFields = "id,employee_code,name,mobile,login_email,role,status,joined_on,is_owner,daily_wage_rate_paise,created_at,updated_at";
const permissionModules = ['PURCHASE','SALES','PAYMENT','RECEIPT','PARTIES','EMPLOYEES','ATTENDANCE','REPORTS','ACCOUNTS','CROPS','SETTINGS'];
function cleanEmployee(row, permissions) {
  return { ...row, id: String(row.id), is_owner: Boolean(row.is_owner), permissions };
}
async function settlementSummary(db, farmerId, transactionId, type, replayed = false) {
  const key=type==='PAYMENT'?'VENDOR_PAYABLE':'CUSTOMER_RECEIVABLE',side=type==='PAYMENT'?'DR':'CR',table=type==='PAYMENT'?'payment_allocations':'receipt_allocations',column=type==='PAYMENT'?'payment_transaction_id':'receipt_transaction_id';
  const reversalTable=type==='PAYMENT'?'payment_allocation_reversals':'receipt_allocation_reversals';
  const row=await db.prepare("SELECT t.id,t.transaction_number,t.transaction_date,t.transaction_type,t.party_id,t.status,t.created_by_employee_name,COALESCE((SELECT SUM(e.amount) FROM transaction_entries e JOIN accounts a ON a.id=e.account_id WHERE e.transaction_id=t.id AND a.system_key=? AND e.transaction_type=?),0) AS amount_paise,p.name AS party_name FROM transactions t LEFT JOIN parties p ON p.id=t.party_id AND p.farmer_id=t.farmer_id WHERE t.id=? AND t.farmer_id=?").bind(key,side,transactionId,farmerId).first();
  if(!row)return null;const allocated=await db.prepare(`SELECT COALESCE(SUM(a.amount),0)-COALESCE((SELECT SUM(r.amount) FROM ${reversalTable} r JOIN ${table} a2 ON a2.id=r.allocation_id WHERE a2.farmer_id=? AND a2.${column}=?),0) AS amount FROM ${table} a WHERE a.farmer_id=? AND a.${column}=?`).bind(farmerId,transactionId,farmerId,transactionId).first(),amount=Number(row.amount_paise),allocatedPaise=Number(allocated?.amount||0);
  return {...row,id:String(row.id),party_id:String(row.party_id),amount_paise:amount,allocated_paise:allocatedPaise,unallocated_paise:amount-allocatedPaise,replayed};
}
async function voucherSummary(db, farmerId, transactionId, type, replayed = false) {
  const debitSide=type==='PURCHASE'?'DR':'CR',controlKey=type==='PURCHASE'?'VENDOR_PAYABLE':'CUSTOMER_RECEIVABLE',settledSide=type==='PURCHASE'?'CR':'DR';
  const row=await db.prepare("SELECT t.id,t.transaction_number,t.transaction_date,t.transaction_type,t.party_id,t.status,t.created_by_employee_name,p.name AS party_name,COALESCE((SELECT SUM(e.amount) FROM transaction_entries e WHERE e.transaction_id=t.id AND e.transaction_type=?),0) AS total_paise,COALESCE((SELECT SUM(e.amount) FROM transaction_entries e JOIN accounts a ON a.id=e.account_id WHERE e.transaction_id=t.id AND a.system_key=? AND e.transaction_type=?),0) AS balance_paise,COALESCE((SELECT SUM(e.amount) FROM transaction_entries e JOIN accounts a ON a.id=e.account_id WHERE e.transaction_id=t.id AND a.system_key IN ('CASH','BANK') AND e.transaction_type=?),0) AS amount_settled_paise FROM transactions t LEFT JOIN parties p ON p.id=t.party_id AND p.farmer_id=t.farmer_id WHERE t.id=? AND t.farmer_id=?").bind(debitSide,controlKey,type==='PURCHASE'?'CR':'DR',settledSide,transactionId,farmerId).first();
  return row?{...row,id:String(row.id),party_id:String(row.party_id),total_paise:Number(row.total_paise),balance_paise:Number(row.balance_paise),amount_settled_paise:Number(row.amount_settled_paise),replayed}:null;
}
function buildSalesFilter(farmerId, params) {
  const from=params.get('from')||null,to=params.get('to')||null,party=params.get('party_id')||null,product=params.get('product_id')||null,crop=params.get('crop_id')||null,status=params.get('status')||null,search=(params.get('search')||'').trim();
  for(const value of [party,product,crop])if(value!==null&&(!/^\d+$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)<1))return {error:'Invalid sales filter'};
  if(from&&!validDate(from)||to&&!validDate(to)||from&&to&&from>to)return {error:'Choose a valid date range'};
  if(status&&!['PAID','PARTIAL','CREDIT','CANCELLED'].includes(status))return {error:'Choose a valid payment status'};
  if(search.length>120)return {error:'Search text is too long'};
  const where=["t.farmer_id=?","t.transaction_type='SALES'","t.status IN ('POSTED','CANCELLED')"];
  const binds=[farmerId];
  if(from){where.push('t.transaction_date>=?');binds.push(from);}if(to){where.push('t.transaction_date<=?');binds.push(to);}
  if(party){where.push('t.party_id=?');binds.push(Number(party));}
  if(crop){where.push('t.crop_department_id=?');binds.push(Number(crop));}
  if(product){where.push('EXISTS(SELECT 1 FROM transaction_items fi WHERE fi.farmer_id=t.farmer_id AND fi.transaction_id=t.id AND fi.product_id=?)');binds.push(Number(product));}
  if(search){where.push("(t.transaction_number LIKE ? OR p.name LIKE ? OR p.mobile LIKE ? OR EXISTS(SELECT 1 FROM transaction_items si WHERE si.farmer_id=t.farmer_id AND si.transaction_id=t.id AND si.item_description LIKE ?))");binds.push(`%${search}%`,`%${search}%`,`%${search}%`,`%${search}%`);}
  const cte=`WITH sales AS (SELECT t.id,t.transaction_number,t.transaction_date,t.party_id,p.name AS party_name,p.mobile AS party_mobile,t.crop_department_id,c.name AS crop_name,t.description,t.reference_number,t.status,t.created_by_employee_name,t.created_at,COALESCE((SELECT SUM(e.amount) FROM transaction_entries e WHERE e.transaction_id=t.id AND e.transaction_type='CR'),0) AS total_paise,COALESCE((SELECT SUM(e.amount) FROM transaction_entries e JOIN accounts a ON a.id=e.account_id WHERE e.transaction_id=t.id AND a.system_key IN ('CASH','BANK') AND e.transaction_type='DR'),0) AS received_at_sale_paise,COALESCE((SELECT SUM(a.amount) FROM receipt_allocations a WHERE a.farmer_id=t.farmer_id AND a.sales_transaction_id=t.id),0)-COALESCE((SELECT SUM(r.amount) FROM receipt_allocation_reversals r JOIN receipt_allocations a ON a.id=r.allocation_id WHERE a.farmer_id=t.farmer_id AND a.sales_transaction_id=t.id),0) AS allocated_receipts_paise FROM transactions t LEFT JOIN parties p ON p.id=t.party_id AND p.farmer_id=t.farmer_id LEFT JOIN crops_departments c ON c.id=t.crop_department_id AND c.farmer_id=t.farmer_id WHERE ${where.join(' AND ')})`;
  return {cte,binds,status};
}
async function employeePermissions(db, farmerId, employeeId) {
  const result = await db.prepare("SELECT module,can_view,can_create,can_edit,can_approve,can_delete FROM employee_permissions WHERE farmer_id=? AND employee_id=? ORDER BY module").bind(farmerId,employeeId).all();
  return Object.fromEntries(result.results.map(p => [p.module,{view:Boolean(p.can_view),create:Boolean(p.can_create),edit:Boolean(p.can_edit),approve:Boolean(p.can_approve),delete:Boolean(p.can_delete)}]));
}
async function api(request, env) {
  const url = new URL(request.url), path = url.pathname, db = env.DB;
  if (request.method === "GET" && path === "/api/health") return response({ status: "ok" });
  try {
    if (request.method === "POST" && path === "/api/auth/register") {
      const x = await parseBody(request), name = typeof x.name === "string" ? x.name.trim() : "", email = typeof x.email === "string" ? x.email.trim().toLowerCase() : "";
      if (name.length < 2 || name.length > 100) return error(400, "Name must be 2 to 100 characters");
      if (!validEmail(email)) return error(400, "Enter a valid email address");
      if (typeof x.password !== "string" || x.password.length < 12 || x.password.length > 128) return error(400, "Password must be 12 to 128 characters");
      const salt = crypto.getRandomValues(new Uint8Array(16));
      let inserted;
      try {
        inserted = await db.prepare("INSERT INTO farmers(name,email,password_salt,password_hash) VALUES(?,?,?,?)").bind(name,email,base64(salt),await passwordHash(x.password,salt)).run();
      } catch (e) { if (String(e).includes("UNIQUE")) return error(409,"An account with this email already exists"); throw e; }
      const owner = await db.prepare("SELECT id,name,role FROM employees WHERE farmer_id=? AND is_owner=1").bind(inserted.meta.last_row_id).first();
      const session = await newSession(db, inserted.meta.last_row_id, owner.id);
      return response({ farmer: { id: String(inserted.meta.last_row_id), name, email }, employee: { id: String(owner.id), name: owner.name, role: owner.role }, permissions: await employeePermissions(db,inserted.meta.last_row_id,owner.id) },201,{"Set-Cookie":cookie(session,SESSION_SECONDS)});
    }
    if (request.method === "POST" && path === "/api/auth/login") {
      const x = await parseBody(request), email = typeof x.email === "string" ? x.email.trim().toLowerCase() : "";
      if (!validEmail(email) || typeof x.password !== "string" || x.password.length > 128) return error(400,"Enter a valid email and password");
      const farmerAccount = await db.prepare("SELECT id,name,email,password_salt,password_hash FROM farmers WHERE email=?").bind(email).first();
      if (farmerAccount) {
        const salt = Uint8Array.from(atob(farmerAccount.password_salt), c => c.charCodeAt(0));
        const candidate = await passwordHash(x.password,salt);
        if (candidate !== farmerAccount.password_hash) return error(401,"Email or password is incorrect");
        const owner = await db.prepare("SELECT id,name,role FROM employees WHERE farmer_id=? AND is_owner=1 AND status='ACTIVE'").bind(farmerAccount.id).first();
        if (!owner) return error(401,"This farm account has no active owner login");
        const session = await newSession(db,farmerAccount.id,owner.id);
        return response({ farmer: { id:String(farmerAccount.id),name:farmerAccount.name,email:farmerAccount.email }, employee: { id:String(owner.id),name:owner.name,role:owner.role }, permissions: await employeePermissions(db,farmerAccount.id,owner.id) },200,{"Set-Cookie":cookie(session,SESSION_SECONDS)});
      }
      const employee = await db.prepare("SELECT e.id,e.farmer_id,e.name,e.login_email,e.password_salt,e.password_hash,e.role,f.name AS farmer_name,f.email AS farmer_email FROM employees e JOIN farmers f ON f.id=e.farmer_id WHERE e.login_email=? COLLATE NOCASE AND e.status='ACTIVE' AND e.is_owner=0").bind(email).first();
      const salt = employee?.password_salt ? Uint8Array.from(atob(employee.password_salt), c => c.charCodeAt(0)) : new Uint8Array(16);
      const candidate = await passwordHash(x.password,salt);
      if (!employee || candidate !== employee.password_hash) return error(401,"Email or password is incorrect");
      const session = await newSession(db,employee.farmer_id,employee.id);
      return response({ farmer:{id:String(employee.farmer_id),name:employee.farmer_name,email:employee.farmer_email}, employee:{id:String(employee.id),name:employee.name,role:employee.role}, permissions: await employeePermissions(db,employee.farmer_id,employee.id) },200,{"Set-Cookie":cookie(session,SESSION_SECONDS)});
    }
    if (request.method === "POST" && path === "/api/auth/logout") {
      const found = request.headers.get("Cookie")?.match(/(?:^|;\s*)farm_session=([^;]+)/);
      if (found) await db.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await sha256(found[1])).run();
      return response({ok:true},200,{"Set-Cookie":cookie("",0)});
    }
    if (request.method === "GET" && path === "/api/auth/me") {
      const farmer = await getFarmer(request,db);
      return farmer ? response({farmer:{id:String(farmer.id),name:farmer.name,email:farmer.email},employee:employeeActor(farmer),permissions:await employeePermissions(db,farmer.id,farmer.employee_id)}) : error(401,"Please sign in");
    }
    const farmer = await getFarmer(request,db);
    if (!farmer) return error(401,"Please sign in");
    if (path === "/api/employees" || path === "/api/employees/") {
      if (farmer.role !== 'OWNER_ADMIN') return error(403,"Only the farm owner can manage employees");
      if (request.method === "GET") {
        const result = await db.prepare("SELECT " + employeeFields + " FROM employees WHERE farmer_id=? ORDER BY is_owner DESC,name COLLATE NOCASE,id").bind(farmer.id).all();
        const permissions = await db.prepare("SELECT employee_id,module,can_view,can_create,can_edit,can_approve,can_delete FROM employee_permissions WHERE farmer_id=?").bind(farmer.id).all();
        const byEmployee = new Map();
        for (const p of permissions.results) {
          const list = byEmployee.get(p.employee_id) || {};
          list[p.module] = { view:Boolean(p.can_view),create:Boolean(p.can_create),edit:Boolean(p.can_edit),approve:Boolean(p.can_approve),delete:Boolean(p.can_delete) };
          byEmployee.set(p.employee_id,list);
        }
        return response(result.results.map(row => cleanEmployee(row,byEmployee.get(row.id)||{})));
      }
      if (request.method === "POST") {
        const x = await parseBody(request), role = x?.role;
        if (!x || typeof x.name !== 'string' || x.name.trim().length < 2 || x.name.trim().length > 120) return error(400,"Employee name must be 2 to 120 characters");
        if (!['MANAGER','DATA_ENTRY_OPERATOR','VIEWER'].includes(role)) return error(400,"Choose Manager, Data Entry Operator, or Viewer");
        if (x.mobile !== undefined && (typeof x.mobile !== 'string' || x.mobile.trim().length > 30)) return error(400,"Mobile number must be at most 30 characters");
        if (!validDate(x.joined_on)) return error(400,"joined_on must be a valid YYYY-MM-DD date");
        if (x.status !== undefined && !['ACTIVE','INACTIVE'].includes(x.status)) return error(400,"status must be ACTIVE or INACTIVE");
        if (x.daily_wage_rate !== undefined && (typeof x.daily_wage_rate !== 'number' || !Number.isFinite(x.daily_wage_rate) || x.daily_wage_rate < 0 || x.daily_wage_rate > 100000 || Math.abs(x.daily_wage_rate*100-Math.round(x.daily_wage_rate*100)) > 0.00001)) return error(400,"Daily wage rate must be a non-negative amount with at most two decimal places");
        let loginEmail = null, saltText = null, hashText = null;
        const suppliedEmail = typeof x.login_email === 'string' ? x.login_email.trim().toLowerCase() : '', suppliedPassword = typeof x.password === 'string' ? x.password : '';
        if (Boolean(suppliedEmail) !== Boolean(suppliedPassword)) return error(400,"Enter both a login email and password, or leave both blank");
        if (suppliedEmail) {
          if (!validEmail(suppliedEmail)) return error(400,"Enter a valid employee login email");
          if (suppliedPassword.length < 12 || suppliedPassword.length > 128) return error(400,"Employee password must be 12 to 128 characters");
          const conflict = await db.prepare("SELECT email AS value FROM farmers WHERE email=? UNION ALL SELECT login_email AS value FROM employees WHERE login_email=? COLLATE NOCASE LIMIT 1").bind(suppliedEmail,suppliedEmail).first();
          if (conflict) return error(409,"This login email is already in use");
          const salt = crypto.getRandomValues(new Uint8Array(16)); loginEmail = suppliedEmail; saltText = base64(salt); hashText = await passwordHash(suppliedPassword,salt);
        }
        const code = "E-" + token().slice(0,12).toUpperCase();
        let row;
        try { row = await db.prepare("INSERT INTO employees(farmer_id,employee_code,name,mobile,login_email,password_salt,password_hash,role,status,joined_on,is_owner,daily_wage_rate_paise) VALUES(?,?,?,?,?,?,?,?,?,?,0,?) RETURNING " + employeeFields)
          .bind(farmer.id,code,x.name.trim(),(x.mobile||'').trim(),loginEmail,saltText,hashText,role,x.status||'ACTIVE',x.joined_on,Math.round((x.daily_wage_rate||0)*100)).first(); }
        catch (e) { if (String(e).includes("UNIQUE")) return error(409,"Employee code or login email is already in use"); throw e; }
        return response(cleanEmployee(row,await employeePermissions(db,farmer.id,row.id)),201);
      }
    }
    const employeePermissionsMatch = path.match(/^\/api\/employees\/(\d+)\/permissions\/?$/);
    if (employeePermissionsMatch) {
      if (farmer.role !== 'OWNER_ADMIN') return error(403,"Only the farm owner can manage employee permissions");
      const id = Number(employeePermissionsMatch[1]);
      if (!Number.isSafeInteger(id) || id < 1) return error(400,"Invalid employee id");
      const employee = await db.prepare("SELECT id,is_owner FROM employees WHERE id=? AND farmer_id=?").bind(id,farmer.id).first();
      if (!employee || employee.is_owner) return error(404,"Employee not found");
      if (request.method === "PUT") {
        const x = await parseBody(request), values = x?.permissions;
        if (!Array.isArray(values) || values.length !== permissionModules.length) return error(400,"Provide permissions for every module");
        const seen = new Set();
        for (const item of values) {
          if (!item || !permissionModules.includes(item.module) || seen.has(item.module) || !['view','create','edit','approve','delete'].every(key => typeof item[key] === 'boolean')) return error(400,"Each module needs valid view, create, edit, approve, and delete permissions");
          seen.add(item.module);
        }
        if (seen.size !== permissionModules.length) return error(400,"Provide permissions for every module");
        const statements = values.map(item => db.prepare("UPDATE employee_permissions SET can_view=?,can_create=?,can_edit=?,can_approve=?,can_delete=?,updated_at=CURRENT_TIMESTAMP WHERE farmer_id=? AND employee_id=? AND module=?")
          .bind(Number(item.view),Number(item.create),Number(item.edit),Number(item.approve),Number(item.delete),farmer.id,id,item.module));
        await db.batch(statements);
        return response({ employee_id:String(id),permissions:await employeePermissions(db,farmer.id,id) });
      }
      if (request.method === "GET") return response({ employee_id:String(id),permissions:await employeePermissions(db,farmer.id,id) });
    }
    const employeeMatch = path.match(/^\/api\/employees\/(\d+)\/?$/);
    if (employeeMatch) {
      if (farmer.role !== 'OWNER_ADMIN') return error(403,"Only the farm owner can manage employees");
      const id = Number(employeeMatch[1]); if (!Number.isSafeInteger(id) || id < 1) return error(400,"Invalid employee id");
      if (request.method === "GET") {
        const row = await db.prepare("SELECT " + employeeFields + " FROM employees WHERE id=? AND farmer_id=?").bind(id,farmer.id).first();
        return row ? response(cleanEmployee(row,await employeePermissions(db,farmer.id,id))) : error(404,"Employee not found");
      }
      if (request.method === "PUT") {
        const x = await parseBody(request), existing = await db.prepare("SELECT id,is_owner FROM employees WHERE id=? AND farmer_id=?").bind(id,farmer.id).first();
        if (!existing || existing.is_owner) return error(404,"Employee not found");
        if (!x || typeof x.name !== 'string' || x.name.trim().length < 2 || x.name.trim().length > 120) return error(400,"Employee name must be 2 to 120 characters");
        if (!['MANAGER','DATA_ENTRY_OPERATOR','VIEWER'].includes(x.role)) return error(400,"Choose Manager, Data Entry Operator, or Viewer");
        if (x.mobile !== undefined && (typeof x.mobile !== 'string' || x.mobile.trim().length > 30)) return error(400,"Mobile number must be at most 30 characters");
        if (!validDate(x.joined_on) || !['ACTIVE','INACTIVE'].includes(x.status)) return error(400,"Provide a valid joining date and active status");
        if (x.daily_wage_rate !== undefined && (typeof x.daily_wage_rate !== 'number' || !Number.isFinite(x.daily_wage_rate) || x.daily_wage_rate < 0 || x.daily_wage_rate > 100000 || Math.abs(x.daily_wage_rate*100-Math.round(x.daily_wage_rate*100)) > 0.00001)) return error(400,"Daily wage rate must be a non-negative amount with at most two decimal places");
        const changesCredentials = Object.hasOwn(x,'login_email') || Object.hasOwn(x,'password');
        let row;
        if (changesCredentials) {
          const suppliedEmail = typeof x.login_email === 'string' ? x.login_email.trim().toLowerCase() : '', suppliedPassword = typeof x.password === 'string' ? x.password : '';
          if (Boolean(suppliedEmail) !== Boolean(suppliedPassword)) return error(400,"Enter both a login email and password, or leave both blank to disable login");
          let saltText=null, hashText=null, loginEmail=null;
          if (suppliedEmail) {
            if (!validEmail(suppliedEmail)) return error(400,"Enter a valid employee login email");
            if (suppliedPassword.length < 12 || suppliedPassword.length > 128) return error(400,"Employee password must be 12 to 128 characters");
            const conflict = await db.prepare("SELECT id FROM farmers WHERE email=? UNION ALL SELECT id FROM employees WHERE login_email=? COLLATE NOCASE AND id<>? LIMIT 1").bind(suppliedEmail,suppliedEmail,id).first();
            if (conflict) return error(409,"This login email is already in use");
            const salt=crypto.getRandomValues(new Uint8Array(16)); loginEmail=suppliedEmail; saltText=base64(salt); hashText=await passwordHash(suppliedPassword,salt);
          }
          try {
            const update = db.prepare("UPDATE employees SET name=?,mobile=?,login_email=?,password_salt=?,password_hash=?,role=?,status=?,joined_on=?,daily_wage_rate_paise=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND farmer_id=?")
              .bind(x.name.trim(),(x.mobile||'').trim(),loginEmail,saltText,hashText,x.role,x.status,x.joined_on,Math.round((x.daily_wage_rate||0)*100),id,farmer.id);
            if(x.status==='INACTIVE'||suppliedEmail) {
              await db.batch([update,db.prepare("DELETE FROM sessions WHERE employee_id=?").bind(id)]);
              row=await db.prepare("SELECT " + employeeFields + " FROM employees WHERE id=? AND farmer_id=?").bind(id,farmer.id).first();
          } else row=await db.prepare("UPDATE employees SET name=?,mobile=?,login_email=?,password_salt=?,password_hash=?,role=?,status=?,joined_on=?,daily_wage_rate_paise=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND farmer_id=? RETURNING " + employeeFields)
              .bind(x.name.trim(),(x.mobile||'').trim(),loginEmail,saltText,hashText,x.role,x.status,x.joined_on,Math.round((x.daily_wage_rate||0)*100),id,farmer.id).first();
          } catch(e){if(String(e).includes('UNIQUE'))return error(409,"Employee login email is already in use");throw e;}
        } else {
          if(x.status==='INACTIVE') {
            await db.batch([
              db.prepare("UPDATE employees SET name=?,mobile=?,role=?,status=?,joined_on=?,daily_wage_rate_paise=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND farmer_id=?").bind(x.name.trim(),(x.mobile||'').trim(),x.role,x.status,x.joined_on,Math.round((x.daily_wage_rate||0)*100),id,farmer.id),
              db.prepare("DELETE FROM sessions WHERE employee_id=?").bind(id)
            ]);
            row=await db.prepare("SELECT " + employeeFields + " FROM employees WHERE id=? AND farmer_id=?").bind(id,farmer.id).first();
          } else row=await db.prepare("UPDATE employees SET name=?,mobile=?,role=?,status=?,joined_on=?,daily_wage_rate_paise=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND farmer_id=? RETURNING " + employeeFields)
            .bind(x.name.trim(),(x.mobile||'').trim(),x.role,x.status,x.joined_on,Math.round((x.daily_wage_rate||0)*100),id,farmer.id).first();
        }
        return row ? response(cleanEmployee(row,await employeePermissions(db,farmer.id,id))) : error(404,"Employee not found");
      }
    }
    if (path === '/api/milk-deliveries' && request.method === 'GET') {
      if (!await hasPermission(db,farmer,'SALES','view')) return error(403,'You do not have permission to view milk deliveries');
      const date=url.searchParams.get('date'), from=url.searchParams.get('from'), to=url.searchParams.get('to'), partyId=url.searchParams.get('party_id');
      for (const value of [date,from,to]) if(value&&!validDate(value)) return error(400,'Enter a valid delivery date range');
      if(from&&to&&from>to) return error(400,'Start date must be before end date');
      if(partyId&&(!/^\d+$/.test(partyId)||Number(partyId)<1)) return error(400,'Invalid customer');
      let sql="SELECT p.id AS party_id,p.name,p.mobile,p.default_milk_rate_paise,d.id,d.delivery_date,d.morning_milli_litres,d.evening_milli_litres,d.rate_paise_per_litre,d.value_paise,d.notes,d.created_by_employee_name,d.updated_by_employee_name,d.updated_at,(SELECT COUNT(*) FROM milk_delivery_invoice_links l WHERE l.farmer_id=d.farmer_id AND l.delivery_id=d.id) AS billed FROM parties p LEFT JOIN milk_deliveries d ON d.party_id=p.id AND d.farmer_id=p.farmer_id";
      const clauses=["p.farmer_id=?","p.status='ACTIVE'","p.party_type IN ('CUSTOMER','BOTH')"],args=[farmer.id];
      if(date){clauses.push('(d.id IS NULL OR d.delivery_date=?)');args.push(date);}
      if(from){clauses.push('(d.id IS NULL OR d.delivery_date>=?)');args.push(from);}
      if(to){clauses.push('(d.id IS NULL OR d.delivery_date<=?)');args.push(to);}
      if(partyId){clauses.push('p.id=?');args.push(Number(partyId));}
      sql+=' WHERE '+clauses.join(' AND ')+' ORDER BY p.name COLLATE NOCASE,p.id,d.delivery_date';
      const result=await db.prepare(sql).bind(...args).all();
      return response(result.results.map(row=>({...row,party_id:String(row.party_id),id:row.id===null?null:String(row.id),default_milk_rate_paise:Number(row.default_milk_rate_paise||0),morning_milli_litres:Number(row.morning_milli_litres||0),evening_milli_litres:Number(row.evening_milli_litres||0),rate_paise_per_litre:Number(row.rate_paise_per_litre??row.default_milk_rate_paise??0),value_paise:Number(row.value_paise||0),billed:Boolean(row.billed)})));
    }
    if (path === '/api/milk-deliveries/bulk' && request.method === 'POST') {
      if (!await hasPermission(db,farmer,'SALES','create')) return error(403,'You do not have permission to save milk deliveries');
      const x=await parseBody(request);
      if(!validDate(x?.delivery_date)||!Array.isArray(x?.deliveries)||x.deliveries.length<1||x.deliveries.length>100) return error(400,'Choose a valid date and provide up to 100 customer entries');
      const seen=new Set(),rows=[];
      for(const item of x.deliveries){
        const partyId=Number(item?.party_id);
        if(!Number.isSafeInteger(partyId)||partyId<1||seen.has(partyId)) return error(400,'Each customer may appear only once');
        seen.add(partyId);
        for(const key of ['morning_litres','evening_litres']) if(typeof item[key]!=='number'||!Number.isFinite(item[key])||item[key]<0||item[key]>99999||Math.abs(item[key]*1000-Math.round(item[key]*1000))>0.00001) return error(400,'Milk quantity must be between 0 and 99,999 litres with up to 3 decimals');
        if(typeof item.rate_per_litre!=='number'||!Number.isFinite(item.rate_per_litre)||item.rate_per_litre<0||item.rate_per_litre>100000||Math.abs(item.rate_per_litre*100-Math.round(item.rate_per_litre*100))>0.00001) return error(400,'Milk rate must be zero or a non-negative rupee amount with at most two decimals');
        if(typeof (item.notes||'')!=='string'||(item.notes||'').length>500) return error(400,'Notes must be at most 500 characters');
        const morning=Math.round(item.morning_litres*1000),evening=Math.round(item.evening_litres*1000),rate=Math.round(item.rate_per_litre*100),value=Math.round((morning+evening)*rate/1000);
        if(!Number.isSafeInteger(value))return error(400,'Milk amount exceeds the supported range');
        const party=await db.prepare("SELECT id FROM parties WHERE id=? AND farmer_id=? AND status='ACTIVE' AND party_type IN ('CUSTOMER','BOTH')").bind(partyId,farmer.id).first();
        if(!party)return error(400,'Choose an active customer belonging to this farm');
        const existing=await db.prepare('SELECT d.id,(SELECT COUNT(*) FROM milk_delivery_invoice_links l WHERE l.farmer_id=d.farmer_id AND l.delivery_id=d.id) AS billed FROM milk_deliveries d WHERE d.farmer_id=? AND d.party_id=? AND d.delivery_date=?').bind(farmer.id,partyId,x.delivery_date).first();
        if(existing?.billed)return error(409,'This delivery has already been billed and cannot be edited');
        rows.push({partyId,morning,evening,rate,value,notes:(item.notes||'').trim()});
      }
      const actor=employeeActor(farmer),statements=[];
      for(const row of rows){
        statements.push(db.prepare("INSERT INTO milk_delivery_audit(farmer_id,delivery_id,party_id,delivery_date,old_morning_milli_litres,new_morning_milli_litres,old_evening_milli_litres,new_evening_milli_litres,old_rate_paise_per_litre,new_rate_paise_per_litre,old_value_paise,new_value_paise,old_notes,new_notes,changed_by_employee_id,changed_by_employee_name) SELECT d.farmer_id,d.id,d.party_id,d.delivery_date,d.morning_milli_litres,?,d.evening_milli_litres,?,d.rate_paise_per_litre,?,d.value_paise,?,d.notes,?,?,? FROM milk_deliveries d WHERE d.farmer_id=? AND d.party_id=? AND d.delivery_date=? AND (d.morning_milli_litres<>? OR d.evening_milli_litres<>? OR d.rate_paise_per_litre<>? OR d.value_paise<>? OR d.notes<>?)").bind(row.morning,row.evening,row.rate,row.value,row.notes,farmer.employee_id,actor.name,farmer.id,row.partyId,x.delivery_date,row.morning,row.evening,row.rate,row.value,row.notes));
        statements.push(db.prepare("INSERT INTO milk_deliveries(farmer_id,party_id,delivery_date,morning_milli_litres,evening_milli_litres,rate_paise_per_litre,value_paise,notes,created_by_employee_id,created_by_employee_name,updated_by_employee_id,updated_by_employee_name) VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(farmer_id,party_id,delivery_date) DO UPDATE SET morning_milli_litres=excluded.morning_milli_litres,evening_milli_litres=excluded.evening_milli_litres,rate_paise_per_litre=excluded.rate_paise_per_litre,value_paise=excluded.value_paise,notes=excluded.notes,updated_by_employee_id=excluded.updated_by_employee_id,updated_by_employee_name=excluded.updated_by_employee_name,updated_at=CURRENT_TIMESTAMP").bind(farmer.id,row.partyId,x.delivery_date,row.morning,row.evening,row.rate,row.value,row.notes,farmer.employee_id,actor.name,farmer.employee_id,actor.name));
      }
      try{await db.batch(statements);}catch(e){if(String(e).includes('billed milk delivery'))return error(409,'A delivery in this batch was already billed; refresh and review the entries');if(String(e).includes('milk customer'))return error(400,'One or more customers are no longer active');throw e;}
      const saved=await db.prepare("SELECT d.id,d.party_id,p.name,d.delivery_date,d.morning_milli_litres,d.evening_milli_litres,d.rate_paise_per_litre,d.value_paise,d.created_by_employee_name,d.updated_by_employee_name FROM milk_deliveries d JOIN parties p ON p.id=d.party_id AND p.farmer_id=d.farmer_id WHERE d.farmer_id=? AND d.delivery_date=? ORDER BY p.name COLLATE NOCASE").bind(farmer.id,x.delivery_date).all();
      return response(saved.results.map(row=>({...row,id:String(row.id),party_id:String(row.party_id),morning_litres:Number(row.morning_milli_litres)/1000,evening_litres:Number(row.evening_milli_litres)/1000,rate_per_litre:Number(row.rate_paise_per_litre)/100,value_paise:Number(row.value_paise)})),200);
    }
    if (path === '/api/milk-invoices' && request.method === 'POST') {
      if (!await hasPermission(db,farmer,'SALES','create')) return error(403,'You do not have permission to create sales invoices');
      const x=await parseBody(request),partyId=Number(x?.party_id);
      if(!Number.isSafeInteger(partyId)||partyId<1||!validDate(x?.from)||!validDate(x?.to)||x.from>x.to)return error(400,'Choose a customer and a valid billing period');
      const party=await db.prepare("SELECT id FROM parties WHERE id=? AND farmer_id=? AND status='ACTIVE' AND party_type IN ('CUSTOMER','BOTH')").bind(partyId,farmer.id).first();
      if(!party)return error(400,'Choose an active customer belonging to this farm');
      const deliveries=await db.prepare("SELECT d.id,d.delivery_date,d.morning_milli_litres,d.evening_milli_litres,d.rate_paise_per_litre,d.value_paise FROM milk_deliveries d LEFT JOIN milk_delivery_invoice_links l ON l.farmer_id=d.farmer_id AND l.delivery_id=d.id WHERE d.farmer_id=? AND d.party_id=? AND d.delivery_date>=? AND d.delivery_date<=? AND l.delivery_id IS NULL AND d.value_paise>0 ORDER BY d.delivery_date,d.id LIMIT 101").bind(farmer.id,partyId,x.from,x.to).all();
      const records=deliveries.results;
      if(!records.length)return error(409,'There are no unbilled milk deliveries with an amount in this period');
      if(records.length>100)return error(400,'Invoice up to 100 delivery days at a time');
      const total=records.reduce((sum,row)=>sum+Number(row.value_paise),0);
      if(!Number.isSafeInteger(total)||total<=0)return error(400,'Invoice amount is outside the supported range');
      const salesAccount=await db.prepare("SELECT id FROM accounts WHERE farmer_id=? AND system_key='DAIRY_SALES' AND status='ACTIVE'").bind(farmer.id).first();
      const receivable=await db.prepare("SELECT id FROM accounts WHERE farmer_id=? AND system_key='CUSTOMER_RECEIVABLE' AND status='ACTIVE'").bind(farmer.id).first();
      if(!salesAccount||!receivable)return error(500,'Required dairy accounting accounts are unavailable');
      const actor=employeeActor(farmer),id=crypto.randomUUID(),number='MIL-'+x.from.replaceAll('-','')+'-'+token().slice(0,8).toUpperCase();
      const statements=[db.prepare("INSERT INTO transactions(id,farmer_id,transaction_number,transaction_date,transaction_type,party_type,party_id,crop_department_id,description,reference_number,status,created_by_employee_id,created_by_employee_name,updated_by_employee_id) VALUES(?,?,?,?, 'SALES','CUSTOMER',?,NULL,?,?, 'DRAFT',?,?,?)").bind(id,farmer.id,number,x.to,partyId,`Milk delivery bill ${x.from} to ${x.to}`,number,farmer.employee_id,actor.name,farmer.employee_id)];
      for(let i=0;i<records.length;i++){const row=records[i];statements.push(db.prepare("INSERT INTO transaction_items(farmer_id,transaction_id,line_number,account_id,item_description,quantity_milli,unit,rate_paise,line_total_paise) VALUES(?,?,?,?,? ,?,'L',?,?)").bind(farmer.id,id,i+1,salesAccount.id,`Milk delivery ${row.delivery_date}`,Number(row.morning_milli_litres)+Number(row.evening_milli_litres),Number(row.rate_paise_per_litre),Number(row.value_paise)));}
      statements.push(db.prepare("INSERT INTO transaction_entries(transaction_id,account_id,transaction_type,amount,description) VALUES(?,?,'DR',?,'Milk customer balance')").bind(id,receivable.id,total));
      statements.push(db.prepare("INSERT INTO transaction_entries(transaction_id,account_id,transaction_type,amount,description) VALUES(?,?,'CR',?,'Dairy sales')").bind(id,salesAccount.id,total));
      statements.push(db.prepare("UPDATE transactions SET status='POSTED',updated_at=CURRENT_TIMESTAMP WHERE id=? AND farmer_id=? AND status='DRAFT'").bind(id,farmer.id));
      for(const row of records)statements.push(db.prepare('INSERT INTO milk_delivery_invoice_links(farmer_id,delivery_id,transaction_id) VALUES(?,?,?)').bind(farmer.id,row.id,id));
      try{await db.batch(statements);}catch(e){if(String(e).includes('milk delivery invoice link is invalid')||String(e).includes('UNIQUE'))return error(409,'Some deliveries were billed already; reload the billing period');throw e;}
      return response({id,transaction_number:number,transaction_date:x.to,total_paise:total,delivery_count:records.length,status:'POSTED'},201);
    }
    if (path === '/api/work-activities' && request.method === 'GET') {
      if(!await hasPermission(db,farmer,'ATTENDANCE','view'))return error(403,'You do not have permission to view work activities');
      const rows=await db.prepare("SELECT id,name,status FROM work_activities WHERE farmer_id=? AND status='ACTIVE' ORDER BY name COLLATE NOCASE,id").bind(farmer.id).all();
      return response(rows.results.map(row=>({...row,id:String(row.id)})));
    }
    if (path === '/api/work-activities' && request.method === 'POST') {
      if(!await hasPermission(db,farmer,'ATTENDANCE','create'))return error(403,'You do not have permission to add work activities');
      const x=await parseBody(request);if(typeof x?.name!=='string'||!x.name.trim()||x.name.trim().length>100)return error(400,'Work name must be 1 to 100 characters');
      try{const row=await db.prepare('INSERT INTO work_activities(farmer_id,name) VALUES(?,?) RETURNING id,name,status').bind(farmer.id,x.name.trim()).first();return response({...row,id:String(row.id)},201);}catch(e){if(String(e).includes('UNIQUE'))return error(409,'This work activity already exists');throw e;}
    }
    if(path==='/api/employee-activity-rates'&&request.method==='GET'){
      if(!await hasPermission(db,farmer,'ATTENDANCE','view'))return error(403,'You do not have permission to view wage rates');
      const employeeId=url.searchParams.get('employee_id');if(employeeId&&(!/^\d+$/.test(employeeId)||Number(employeeId)<1))return error(400,'Invalid employee');
      const rows=await db.prepare("SELECT r.employee_id,r.activity_id,w.name AS activity_name,r.rate_paise FROM employee_activity_rates r JOIN work_activities w ON w.id=r.activity_id AND w.farmer_id=r.farmer_id WHERE r.farmer_id=? AND (? IS NULL OR r.employee_id=?) ORDER BY r.employee_id,w.name COLLATE NOCASE").bind(farmer.id,employeeId?Number(employeeId):null,employeeId?Number(employeeId):null).all();
      return response(rows.results.map(r=>({...r,employee_id:String(r.employee_id),activity_id:String(r.activity_id),rate_paise:Number(r.rate_paise)})));
    }
    if (path === '/api/attendance' && request.method === 'GET') {
      if(!await hasPermission(db,farmer,'ATTENDANCE','view'))return error(403,'You do not have permission to view attendance');
      const date=url.searchParams.get('date'),from=url.searchParams.get('from'),to=url.searchParams.get('to');
      for(const value of [date,from,to])if(value&&!validDate(value))return error(400,'Enter a valid attendance date');
      if(from&&to&&from>to)return error(400,'Start date must be before end date');
      if(from||to){const rows=await db.prepare("SELECT e.id AS employee_id,e.employee_code,e.name,e.mobile,e.daily_wage_rate_paise,COUNT(a.id) AS records,SUM(CASE WHEN a.attendance_status='PRESENT' THEN 1 WHEN a.attendance_status='HALF_DAY' THEN 0.5 ELSE 0 END) AS days_worked,COALESCE(SUM(a.wage_amount_paise),0) AS earned_paise FROM employees e LEFT JOIN attendance_records a ON a.employee_id=e.id AND a.farmer_id=e.farmer_id AND (? IS NULL OR a.attendance_date>=?) AND (? IS NULL OR a.attendance_date<=?) WHERE e.farmer_id=? AND e.status='ACTIVE' GROUP BY e.id ORDER BY e.name COLLATE NOCASE").bind(from,from,to,to,farmer.id).all();return response(rows.results.map(r=>({...r,employee_id:String(r.employee_id),daily_wage_rate_paise:Number(r.daily_wage_rate_paise),records:Number(r.records),days_worked:Number(r.days_worked||0),earned_paise:Number(r.earned_paise)})));}
      const target=date||new Date().toISOString().slice(0,10),rows=await db.prepare("SELECT e.id AS employee_id,e.employee_code,e.name,e.mobile,e.daily_wage_rate_paise,a.id,a.attendance_status,a.activity_id,w.name AS activity_name,a.crop_department_id,c.name AS crop_name,a.wage_rate_paise,a.wage_method,a.wage_amount_paise,a.notes,a.updated_by_employee_name FROM employees e LEFT JOIN attendance_records a ON a.employee_id=e.id AND a.farmer_id=e.farmer_id AND a.attendance_date=? LEFT JOIN work_activities w ON w.id=a.activity_id AND w.farmer_id=a.farmer_id LEFT JOIN crops_departments c ON c.id=a.crop_department_id AND c.farmer_id=a.farmer_id WHERE e.farmer_id=? AND e.status='ACTIVE' ORDER BY e.name COLLATE NOCASE").bind(target,farmer.id).all();
      return response(rows.results.map(r=>({...r,employee_id:String(r.employee_id),id:r.id===null?null:String(r.id),activity_id:r.activity_id===null?null:String(r.activity_id),crop_department_id:r.crop_department_id===null?null:String(r.crop_department_id),daily_wage_rate_paise:Number(r.daily_wage_rate_paise),wage_rate_paise:Number(r.wage_rate_paise||0),wage_amount_paise:Number(r.wage_amount_paise||0)})));
    }
    if (path === '/api/attendance/bulk' && request.method === 'POST') {
      if(!await hasPermission(db,farmer,'ATTENDANCE','create'))return error(403,'You do not have permission to save attendance');
      const x=await parseBody(request);if(!validDate(x?.attendance_date)||!Array.isArray(x?.entries)||x.entries.length<1||x.entries.length>100)return error(400,'Choose a date and provide up to 100 worker entries');
      const seen=new Set(),entries=[];
      for(const item of x.entries){
        const employeeId=Number(item?.employee_id),activityId=item?.activity_id?Number(item.activity_id):null,cropId=item?.crop_department_id?Number(item.crop_department_id):null;
        if(!Number.isSafeInteger(employeeId)||employeeId<1||seen.has(employeeId))return error(400,'Each worker may appear only once');seen.add(employeeId);
        if(!['PRESENT','HALF_DAY','ABSENT'].includes(item.status)||!['PERSON','WORK','NONE'].includes(item.wage_method))return error(400,'Choose a valid attendance status and wage method');
        if(activityId!==null&&(!Number.isSafeInteger(activityId)||!await db.prepare("SELECT id FROM work_activities WHERE id=? AND farmer_id=? AND status='ACTIVE'").bind(activityId,farmer.id).first()))return error(400,'Choose an active work activity from this farm');
        if(cropId!==null&&(!Number.isSafeInteger(cropId)||!await db.prepare("SELECT id FROM crops_departments WHERE id=? AND farmer_id=? AND status='ACTIVE'").bind(cropId,farmer.id).first()))return error(400,'Choose an active crop from this farm');
        const employee=await db.prepare("SELECT id,daily_wage_rate_paise FROM employees WHERE id=? AND farmer_id=? AND status='ACTIVE'").bind(employeeId,farmer.id).first();if(!employee)return error(400,'Choose an active worker from this farm');
        if(await db.prepare("SELECT EXISTS(SELECT 1 FROM attendance_records a JOIN attendance_wage_links l ON l.farmer_id=a.farmer_id AND l.attendance_id=a.id WHERE a.farmer_id=? AND a.employee_id=? AND a.attendance_date=?) OR EXISTS(SELECT 1 FROM employee_wage_sheets s WHERE s.farmer_id=? AND s.employee_id=? AND s.period_start<=? AND s.period_end>=?) AS locked").bind(farmer.id,employeeId,x.attendance_date,farmer.id,employeeId,x.attendance_date,x.attendance_date).first().then(row=>Boolean(row?.locked)))return error(409,'This attendance date is already included in a posted wage sheet');
        let rate=Number(employee.daily_wage_rate_paise),method=rate?'PERSON':'NONE';
        if(item.wage_method==='WORK'&&activityId){
          if(typeof item.work_rate!=='number'||!Number.isFinite(item.work_rate)||item.work_rate<=0||item.work_rate>100000||Math.abs(item.work_rate*100-Math.round(item.work_rate*100))>0.00001)return error(400,'Enter a valid work rate for this activity');
          rate=Math.round(item.work_rate*100);method='WORK';
        }else if(item.wage_method==='NONE'){rate=0;method='NONE';}
        else if(item.wage_method==='WORK'&&!activityId)return error(400,'Choose a work activity before using a work rate');
        const amount=item.status==='PRESENT'?rate:item.status==='HALF_DAY'?Math.round(rate/2):0;
        entries.push({employeeId,activityId,cropId,status:item.status,rate,method,amount,notes:String(item.notes||'').trim().slice(0,500)});
      }
      const actor=employeeActor(farmer),statements=[];
      for(const entry of entries){
        if(entry.method==='WORK')statements.push(db.prepare("INSERT INTO employee_activity_rates(farmer_id,employee_id,activity_id,rate_paise) VALUES(?,?,?,?) ON CONFLICT(farmer_id,employee_id,activity_id) DO UPDATE SET rate_paise=excluded.rate_paise,updated_at=CURRENT_TIMESTAMP").bind(farmer.id,entry.employeeId,entry.activityId,entry.rate));
        statements.push(db.prepare("INSERT INTO attendance_audit(farmer_id,attendance_id,employee_id,attendance_date,old_status,new_status,old_activity_id,new_activity_id,old_crop_department_id,new_crop_department_id,old_rate_paise,new_rate_paise,old_amount_paise,new_amount_paise,old_notes,new_notes,changed_by_employee_id,changed_by_employee_name) SELECT a.farmer_id,a.id,a.employee_id,a.attendance_date,a.attendance_status,?,a.activity_id,?,a.crop_department_id,?,a.wage_rate_paise,?,a.wage_amount_paise,?,a.notes,?,?,? FROM attendance_records a WHERE a.farmer_id=? AND a.employee_id=? AND a.attendance_date=? AND (a.attendance_status<>? OR a.activity_id IS NOT ? OR a.crop_department_id IS NOT ? OR a.wage_rate_paise<>? OR a.wage_amount_paise<>? OR a.notes<>?)").bind(entry.status,entry.activityId,entry.cropId,entry.rate,entry.amount,entry.notes,farmer.employee_id,actor.name,farmer.id,entry.employeeId,x.attendance_date,entry.status,entry.activityId,entry.cropId,entry.rate,entry.amount,entry.notes));
        statements.push(db.prepare("INSERT INTO attendance_records(farmer_id,employee_id,attendance_date,attendance_status,activity_id,crop_department_id,wage_rate_paise,wage_method,wage_amount_paise,notes,created_by_employee_id,created_by_employee_name,updated_by_employee_id,updated_by_employee_name) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(farmer_id,employee_id,attendance_date) DO UPDATE SET attendance_status=excluded.attendance_status,activity_id=excluded.activity_id,crop_department_id=excluded.crop_department_id,wage_rate_paise=excluded.wage_rate_paise,wage_method=excluded.wage_method,wage_amount_paise=excluded.wage_amount_paise,notes=excluded.notes,updated_by_employee_id=excluded.updated_by_employee_id,updated_by_employee_name=excluded.updated_by_employee_name,updated_at=CURRENT_TIMESTAMP").bind(farmer.id,entry.employeeId,x.attendance_date,entry.status,entry.activityId,entry.cropId,entry.rate,entry.method,entry.amount,entry.notes,farmer.employee_id,actor.name,farmer.employee_id,actor.name));
      }
      try{await db.batch(statements);}catch(e){throw e;}
      return response({attendance_date:x.attendance_date,saved:entries.length,updated_by_employee_name:actor.name},200);
    }
    if (path === '/api/wage-summary' && request.method === 'GET') {
      if(!await hasPermission(db,farmer,'ATTENDANCE','view'))return error(403,'You do not have permission to view wage summaries');
      const from=url.searchParams.get('from'),to=url.searchParams.get('to');
      if(!validDate(from)||!validDate(to)||from>to)return error(400,'Choose a valid wage period');
      const rows=await db.prepare(`SELECT e.id AS employee_id,e.name,e.status,
        (SELECT COUNT(*) FROM attendance_records a WHERE a.farmer_id=e.farmer_id AND a.employee_id=e.id AND a.attendance_date>=? AND a.attendance_date<=?) AS records,
        (SELECT COALESCE(SUM(CASE WHEN a.attendance_status='PRESENT' THEN 1 WHEN a.attendance_status='HALF_DAY' THEN 0.5 ELSE 0 END),0) FROM attendance_records a WHERE a.farmer_id=e.farmer_id AND a.employee_id=e.id AND a.attendance_date>=? AND a.attendance_date<=?) AS days_worked,
        (SELECT COALESCE(SUM(a.wage_amount_paise),0) FROM attendance_records a WHERE a.farmer_id=e.farmer_id AND a.employee_id=e.id AND a.attendance_date>=? AND a.attendance_date<=?) AS earned_paise,
        (SELECT COALESCE(SUM(s.advance_applied_paise),0) FROM employee_wage_sheets s WHERE s.farmer_id=e.farmer_id AND s.employee_id=e.id AND s.period_start>=? AND s.period_end<=?) AS advance_applied_paise,
        (SELECT COALESCE(SUM(a.amount_paise),0) FROM employee_wage_allocations a JOIN employee_wage_sheets s ON s.transaction_id=a.wage_sheet_transaction_id AND s.farmer_id=a.farmer_id JOIN transactions t ON t.id=a.payment_transaction_id AND t.farmer_id=a.farmer_id AND t.status='POSTED' WHERE a.farmer_id=e.farmer_id AND a.employee_id=e.id AND s.period_start>=? AND s.period_end<=?) AS paid_paise,
        (SELECT COALESCE(SUM(s.payable_paise),0) FROM employee_wage_sheets s WHERE s.farmer_id=e.farmer_id AND s.employee_id=e.id AND s.period_start>=? AND s.period_end<=?)-(SELECT COALESCE(SUM(a.amount_paise),0) FROM employee_wage_allocations a JOIN employee_wage_sheets s ON s.transaction_id=a.wage_sheet_transaction_id AND s.farmer_id=a.farmer_id JOIN transactions t ON t.id=a.payment_transaction_id AND t.farmer_id=a.farmer_id AND t.status='POSTED' WHERE a.farmer_id=e.farmer_id AND a.employee_id=e.id AND s.period_start>=? AND s.period_end<=?) AS balance_paise,
        (SELECT COALESCE(SUM(a.amount_paise),0)-COALESCE((SELECT SUM(u.amount_paise) FROM employee_wage_advance_uses u WHERE u.farmer_id=a.farmer_id AND u.advance_id=a.id),0) FROM employee_wage_advances a WHERE a.farmer_id=e.farmer_id AND a.employee_id=e.id) AS advance_balance_paise
        FROM employees e WHERE e.farmer_id=? AND ((SELECT COUNT(*) FROM attendance_records a WHERE a.farmer_id=e.farmer_id AND a.employee_id=e.id AND a.attendance_date>=? AND a.attendance_date<=?)>0 OR EXISTS(SELECT 1 FROM employee_wage_sheets s WHERE s.farmer_id=e.farmer_id AND s.employee_id=e.id AND s.period_start>=? AND s.period_end<=?)) ORDER BY e.name COLLATE NOCASE`).bind(from,to,from,to,from,to,from,to,from,to,from,to,from,to,farmer.id,from,to,from,to).all();
      return response(rows.results.map(r=>({...r,employee_id:String(r.employee_id),records:Number(r.records),days_worked:Number(r.days_worked),earned_paise:Number(r.earned_paise),advance_applied_paise:Number(r.advance_applied_paise),paid_paise:Number(r.paid_paise),balance_paise:Number(r.balance_paise||0),advance_balance_paise:Number(r.advance_balance_paise)})));
    }
    if(path==='/api/wage-sheets'&&request.method==='POST'){
      if(!await hasPermission(db,farmer,'ACCOUNTS','approve'))return error(403,'Approval permission is required to post a wage sheet');
      const x=await parseBody(request);if(!validDate(x?.from)||!validDate(x?.to)||x.from>x.to||(Date.parse(x.to)-Date.parse(x.from))/86400000>30)return error(400,'Choose a wage period of 1 to 31 days');
      const pending=await db.prepare("SELECT a.id,a.employee_id,e.name AS employee_name,a.attendance_date,a.wage_amount_paise FROM attendance_records a JOIN employees e ON e.id=a.employee_id AND e.farmer_id=a.farmer_id LEFT JOIN attendance_wage_links l ON l.farmer_id=a.farmer_id AND l.attendance_id=a.id WHERE a.farmer_id=? AND a.attendance_date>=? AND a.attendance_date<=? AND a.wage_amount_paise>0 AND l.attendance_id IS NULL ORDER BY e.name COLLATE NOCASE,a.attendance_date,a.id").bind(farmer.id,x.from,x.to).all();
      if(!pending.results.length)return error(409,'No unposted attendance wages exist in this period');
      const labour=await db.prepare("SELECT id FROM accounts WHERE farmer_id=? AND system_key='LABOUR' AND status='ACTIVE'").bind(farmer.id).first(),payable=await db.prepare("SELECT id FROM accounts WHERE farmer_id=? AND system_key='EMPLOYEE_WAGE_PAYABLE' AND status='ACTIVE'").bind(farmer.id).first(),advanceAccount=await db.prepare("SELECT id FROM accounts WHERE farmer_id=? AND system_key='EMPLOYEE_ADVANCES' AND status='ACTIVE'").bind(farmer.id).first();
      if(!labour||!payable||!advanceAccount)return error(500,'Wage accounting accounts are unavailable');
      const groups=new Map();for(const row of pending.results){const key=String(row.employee_id),group=groups.get(key)||{employeeId:Number(row.employee_id),name:row.employee_name,earned:0,rows:[]};group.earned+=Number(row.wage_amount_paise);group.rows.push(row);groups.set(key,group);}
      const actor=employeeActor(farmer),created=[],statements=[];
      for(const group of groups.values()){
        const existing=await db.prepare('SELECT transaction_id FROM employee_wage_sheets WHERE farmer_id=? AND employee_id=? AND period_start=? AND period_end=?').bind(farmer.id,group.employeeId,x.from,x.to).first();if(existing)return error(409,'A wage sheet already exists for this employee and period');
        const advances=await db.prepare("SELECT a.id,a.amount_paise-COALESCE((SELECT SUM(u.amount_paise) FROM employee_wage_advance_uses u WHERE u.farmer_id=a.farmer_id AND u.advance_id=a.id),0) AS remaining FROM employee_wage_advances a JOIN transactions t ON t.id=a.payment_transaction_id AND t.farmer_id=a.farmer_id AND t.status='POSTED' WHERE a.farmer_id=? AND a.employee_id=? ORDER BY a.id").bind(farmer.id,group.employeeId).all();
        let toApply=Math.min(group.earned,advances.results.reduce((sum,a)=>sum+Number(a.remaining),0));const uses=[];for(const advance of advances.results){if(!toApply)break;const amount=Math.min(toApply,Number(advance.remaining));if(amount>0)uses.push({id:Number(advance.id),amount});toApply-=amount;}
        const applied=uses.reduce((sum,u)=>sum+u.amount,0),net=group.earned-applied,id=crypto.randomUUID(),number='WAGE-'+x.to.replaceAll('-','')+'-'+token().slice(0,8).toUpperCase(),description=`Wages ${group.name} ${x.from} to ${x.to}`;
        statements.push(db.prepare("INSERT INTO transactions(id,farmer_id,transaction_number,transaction_date,transaction_type,description,reference_number,status,created_by_employee_id,created_by_employee_name,updated_by_employee_id) VALUES(?,?,?,?,'JOURNAL',?,?,'DRAFT',?,?,?)").bind(id,farmer.id,number,x.to,description,`${x.from}..${x.to}`,farmer.employee_id,actor.name,farmer.employee_id));
        statements.push(db.prepare("INSERT INTO transaction_entries(transaction_id,account_id,transaction_type,amount,description) VALUES(?,?,'DR',?,'Labour earned')").bind(id,labour.id,group.earned));
        if(net>0)statements.push(db.prepare("INSERT INTO transaction_entries(transaction_id,account_id,transaction_type,amount,description) VALUES(?,?,'CR',?,'Employee wage payable')").bind(id,payable.id,net));
        if(applied>0)statements.push(db.prepare("INSERT INTO transaction_entries(transaction_id,account_id,transaction_type,amount,description) VALUES(?,?,'CR',?,'Employee advances applied')").bind(id,advanceAccount.id,applied));
        statements.push(db.prepare("UPDATE transactions SET status='POSTED',updated_at=CURRENT_TIMESTAMP WHERE id=? AND farmer_id=? AND status='DRAFT'").bind(id,farmer.id));
        statements.push(db.prepare('INSERT INTO employee_wage_sheets(transaction_id,farmer_id,employee_id,period_start,period_end,earned_paise,advance_applied_paise,payable_paise,created_by_employee_id,created_by_employee_name) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id,farmer.id,group.employeeId,x.from,x.to,group.earned,applied,net,farmer.employee_id,actor.name));
        for(const row of group.rows)statements.push(db.prepare('INSERT INTO attendance_wage_links(farmer_id,attendance_id,wage_sheet_transaction_id) VALUES(?,?,?)').bind(farmer.id,Number(row.id),id));
        for(const use of uses)statements.push(db.prepare('INSERT INTO employee_wage_advance_uses(farmer_id,employee_id,advance_id,wage_sheet_transaction_id,amount_paise) VALUES(?,?,?,?,?)').bind(farmer.id,group.employeeId,use.id,id,use.amount));
        created.push({transaction_id:id,transaction_number:number,employee_id:String(group.employeeId),employee_name:group.name,earned_paise:group.earned,advance_applied_paise:applied,payable_paise:net});
      }
      try{await db.batch(statements);}catch(e){if(String(e).includes('UNIQUE'))return error(409,'A wage sheet or attendance entry changed; reload the period');throw e;}
      return response({from:x.from,to:x.to,sheets:created},201);
    }
    if(path==='/api/employee-wage-payments'&&request.method==='POST'){
      if(!await hasPermission(db,farmer,'PAYMENT','create'))return error(403,'You do not have permission to record wage payments');
      const x=await parseBody(request),employeeId=Number(x?.employee_id),amount=toPaise(x?.amount);
      if(!Number.isSafeInteger(employeeId)||employeeId<1||amount===null||!validDate(x?.transaction_date)||!['CASH','UPI','BANK_TRANSFER','CHEQUE','OTHER'].includes(x?.mode))return error(400,'Enter a worker, valid amount, date, and payment mode');
      if(typeof x.idempotency_key!=='string'||x.idempotency_key.length<16||x.idempotency_key.length>120)return error(400,'Invalid idempotency key');
      const prior=await db.prepare('SELECT t.id,t.transaction_number,p.amount_paise FROM transactions t JOIN employee_wage_payments p ON p.transaction_id=t.id AND p.farmer_id=t.farmer_id WHERE t.farmer_id=? AND t.idempotency_key=?').bind(farmer.id,x.idempotency_key).first();if(prior)return response({...prior,id:String(prior.id),replayed:true},200);
      const employee=await db.prepare('SELECT id,name FROM employees WHERE id=? AND farmer_id=?').bind(employeeId,farmer.id).first();if(!employee)return error(404,'Employee not found');
      const cash=await db.prepare("SELECT id FROM accounts WHERE id=? AND farmer_id=? AND status='ACTIVE' AND system_key IN ('CASH','BANK')").bind(Number(x.account_id),farmer.id).first();if(!cash)return error(400,'Choose an active cash or bank account');
      const open=await db.prepare("SELECT s.transaction_id,s.payable_paise-COALESCE(SUM(a.amount_paise),0) AS due FROM employee_wage_sheets s LEFT JOIN employee_wage_allocations a ON a.wage_sheet_transaction_id=s.transaction_id AND a.farmer_id=s.farmer_id LEFT JOIN transactions t ON t.id=s.transaction_id AND t.farmer_id=s.farmer_id AND t.status='POSTED' WHERE s.farmer_id=? AND s.employee_id=? GROUP BY s.transaction_id HAVING due>0 ORDER BY s.period_end,s.created_at,s.transaction_id").bind(farmer.id,employeeId).all();
      const liabilityTotal=open.results.reduce((sum,row)=>sum+Number(row.due),0),allocated=Math.min(amount,liabilityTotal),advanceAmount=amount-allocated;
      const payable=await db.prepare("SELECT id FROM accounts WHERE farmer_id=? AND system_key='EMPLOYEE_WAGE_PAYABLE' AND status='ACTIVE'").bind(farmer.id).first(),advanceAccount=await db.prepare("SELECT id FROM accounts WHERE farmer_id=? AND system_key='EMPLOYEE_ADVANCES' AND status='ACTIVE'").bind(farmer.id).first();if(!payable||!advanceAccount)return error(500,'Wage accounting accounts are unavailable');
      const actor=employeeActor(farmer),id=crypto.randomUUID(),number='WPM-'+x.transaction_date.replaceAll('-','')+'-'+token().slice(0,8).toUpperCase(),statements=[db.prepare("INSERT INTO transactions(id,farmer_id,transaction_number,transaction_date,transaction_type,party_type,description,reference_number,status,created_by_employee_id,created_by_employee_name,updated_by_employee_id,idempotency_key) VALUES(?,?,?,?,'PAYMENT','OTHER',?,?, 'DRAFT',?,?,?,?)").bind(id,farmer.id,number,x.transaction_date,`Wage payment to ${employee.name}`,String(x.reference_number||'').slice(0,120),farmer.employee_id,actor.name,farmer.employee_id,x.idempotency_key)];
      if(allocated>0)statements.push(db.prepare("INSERT INTO transaction_entries(transaction_id,account_id,transaction_type,amount,description) VALUES(?,?,'DR',?,'Settle employee wages payable')").bind(id,payable.id,allocated));
      if(advanceAmount>0)statements.push(db.prepare("INSERT INTO transaction_entries(transaction_id,account_id,transaction_type,amount,description) VALUES(?,?,'DR',?,'Employee wage advance')").bind(id,advanceAccount.id,advanceAmount));
      statements.push(db.prepare('INSERT INTO transaction_entries(transaction_id,account_id,transaction_type,amount,description) VALUES(?,?,\'CR\',?,?)').bind(id,cash.id,amount,`Wage payment ${x.mode}`));
      statements.push(db.prepare("UPDATE transactions SET status='POSTED',updated_at=CURRENT_TIMESTAMP WHERE id=? AND farmer_id=? AND status='DRAFT'").bind(id,farmer.id));
      statements.push(db.prepare('INSERT INTO employee_wage_payments(transaction_id,farmer_id,employee_id,amount_paise,cash_account_id) VALUES(?,?,?,?,?)').bind(id,farmer.id,employeeId,amount,cash.id));
      let remaining=allocated;for(const row of open.results){if(!remaining)break;const part=Math.min(remaining,Number(row.due));statements.push(db.prepare('INSERT INTO employee_wage_allocations(farmer_id,employee_id,payment_transaction_id,wage_sheet_transaction_id,amount_paise) VALUES(?,?,?,?,?)').bind(farmer.id,employeeId,id,row.transaction_id,part));remaining-=part;}
      if(advanceAmount>0)statements.push(db.prepare('INSERT INTO employee_wage_advances(farmer_id,employee_id,payment_transaction_id,amount_paise) VALUES(?,?,?,?)').bind(farmer.id,employeeId,id,advanceAmount));
      try{await db.batch(statements);}catch(e){if(String(e).includes('UNIQUE')){const replay=await db.prepare('SELECT id,transaction_number FROM transactions WHERE farmer_id=? AND idempotency_key=?').bind(farmer.id,x.idempotency_key).first();if(replay)return response({...replay,replayed:true},200);}throw e;}
      return response({id,transaction_number:number,employee_id:String(employeeId),employee_name:employee.name,amount_paise:amount,settled_paise:allocated,advance_paise:advanceAmount,status:'POSTED'},201);
    }
    if (path === "/api/parties" || path === "/api/parties/") {
      const action = request.method === 'GET' ? 'view' : request.method === 'POST' ? 'create' : null;
      if (action === 'view' && !await hasPermission(db,farmer,'PARTIES','view') && !await hasPermission(db,farmer,'SALES','view') && !await hasPermission(db,farmer,'PURCHASE','view')) return error(403,"You do not have permission for this action");
      if (action === 'create' && !await hasPermission(db,farmer,'PARTIES','create')) return error(403,"You do not have permission for this action");
      if (request.method === "GET") {
        const type = url.searchParams.get("type"), status = url.searchParams.get("status");
        if (type && !['CUSTOMER','VENDOR','BOTH'].includes(type)) return error(400,"Invalid party type filter");
        if (status && !['ACTIVE','INACTIVE'].includes(status)) return error(400,"Invalid party status filter");
        const clauses = ["farmer_id=?"], args = [farmer.id];
        if (type) { clauses.push("(party_type=? OR party_type='BOTH')"); args.push(type); }
        if (status) { clauses.push("status=?"); args.push(status); }
        const result = await db.prepare("SELECT " + partyFields + " FROM parties WHERE " + clauses.join(" AND ") + " ORDER BY name COLLATE NOCASE,id").bind(...args).all();
        return response(result.results.map(row => ({ ...row, id: String(row.id) })));
      }
      if (request.method === "POST") {
        const x = await parseBody(request), invalid = validateParty(x); if (invalid) return error(400,invalid);
        const partyCode = "P-" + token().slice(0,12).toUpperCase();
        let row;
        try {
          row = await db.prepare("INSERT INTO parties(farmer_id,party_code,name,mobile,address,party_type,status,default_milk_rate_paise) VALUES(?,?,?,?,?,?,?,?) RETURNING " + partyFields)
            .bind(farmer.id,partyCode,x.name.trim(),(x.mobile||"").trim(),(x.address||"").trim(),x.party_type,x.status||"ACTIVE",Math.round((x.default_milk_rate||0)*100)).first();
        } catch (e) { if (String(e).includes("UNIQUE")) return error(409,"Could not assign a unique party code; please try again"); throw e; }
        return response({ ...row, id: String(row.id) },201);
      }
    }
    const partyMatch = path.match(/^\/api\/parties\/(\d+)\/?$/);
    if (partyMatch) {
      const id = Number(partyMatch[1]); if (!Number.isSafeInteger(id) || id < 1) return error(400,"Invalid party id");
      if (request.method === "GET") {
        if (!await hasPermission(db,farmer,'PARTIES','view')) return error(403,"You do not have permission for this action");
        const row = await db.prepare("SELECT " + partyFields + " FROM parties WHERE id=? AND farmer_id=?").bind(id,farmer.id).first();
        return row ? response({ ...row, id: String(row.id) }) : error(404,"Party not found");
      }
      if (request.method === "PUT") {
        if (!await hasPermission(db,farmer,'PARTIES','edit')) return error(403,"You do not have permission for this action");
        const x = await parseBody(request), invalid = validateParty(x); if (invalid) return error(400,invalid);
        const row = await db.prepare("UPDATE parties SET name=?,mobile=?,address=?,party_type=?,status=?,default_milk_rate_paise=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND farmer_id=? RETURNING " + partyFields)
          .bind(x.name.trim(),(x.mobile||"").trim(),(x.address||"").trim(),x.party_type,x.status||"ACTIVE",Math.round((x.default_milk_rate||0)*100),id,farmer.id).first();
        return row ? response({ ...row, id: String(row.id) }) : error(404,"Party not found");
      }
    }
    if (path === "/api/accounts" || path === "/api/accounts/") {
      if (request.method === "GET") {
        if (!await hasPermission(db,farmer,'ACCOUNTS','view')) return error(403,"You do not have permission for this action");
        const result = await db.prepare("SELECT " + accountFields + " FROM accounts WHERE farmer_id=? ORDER BY account_code,id").bind(farmer.id).all();
        return response(result.results.map(row => ({ ...row, id: String(row.id), is_system: Boolean(row.is_system) })));
      }
      if (request.method === "POST") {
        if (!await hasPermission(db,farmer,'ACCOUNTS','create')) return error(403,"You do not have permission for this action");
        const x = await parseBody(request);
        if (!x || typeof x !== "object" || typeof x.account_code !== "string" || !/^[A-Za-z0-9._-]{1,30}$/.test(x.account_code.trim())) return error(400,"account_code must be 1 to 30 letters, numbers, dots, underscores, or hyphens");
        if (typeof x.name !== "string" || !x.name.trim() || x.name.trim().length > 120) return error(400,"Name is required and must be at most 120 characters");
        if (!['ASSET','LIABILITY','EQUITY','INCOME','EXPENSE'].includes(x.account_type)) return error(400,"account_type must be ASSET, LIABILITY, EQUITY, INCOME, or EXPENSE");
        const duplicate = await db.prepare("SELECT id FROM accounts WHERE farmer_id=? AND (account_code=? OR name=? COLLATE NOCASE) LIMIT 1").bind(farmer.id,x.account_code.trim(),x.name.trim()).first();
        if (duplicate) return error(409,"An account with this code or name already exists");
        let row;
        try { row = await db.prepare("INSERT INTO accounts(farmer_id,account_code,name,account_type,is_system) VALUES(?,?,?,?,0) RETURNING " + accountFields).bind(farmer.id,x.account_code.trim(),x.name.trim(),x.account_type).first(); }
        catch (e) { if (String(e).includes("UNIQUE")) return error(409,"An account with this code or name already exists"); throw e; }
        return response({ ...row, id: String(row.id), is_system: Boolean(row.is_system) },201);
      }
    }
    if (path === '/api/products' || path === '/api/products/') {
      if (request.method === 'GET') {
        const mayRead = await hasPermission(db,farmer,'CROPS','view') || await hasPermission(db,farmer,'PURCHASE','view') || await hasPermission(db,farmer,'SALES','view');
        if (!mayRead) return error(403,'You do not have permission to view products');
        const status=url.searchParams.get('status'),category=url.searchParams.get('category');
        if(status&&!['ACTIVE','INACTIVE'].includes(status))return error(400,'Invalid product status');
        if(category&&!['MILK','VEGETABLE','FRUIT','GRAIN','FLOWER','OTHER'].includes(category))return error(400,'Invalid product category');
        const clauses=['p.farmer_id=?'],args=[farmer.id];if(status){clauses.push('p.status=?');args.push(status);}if(category){clauses.push('p.category=?');args.push(category);}
        const rows=await db.prepare(`SELECT p.${farmProductFields.split(',').join(',p.')},u.name AS default_unit_name,u.symbol AS default_unit_symbol,u.unit_kind AS default_unit_kind FROM farm_products p JOIN farm_units u ON u.id=p.default_unit_id AND u.farmer_id=p.farmer_id WHERE ${clauses.join(' AND ')} ORDER BY p.name COLLATE NOCASE,p.id`).bind(...args).all();
        return response(rows.results.map(row=>({...row,id:String(row.id),default_unit_id:String(row.default_unit_id),default_purchase_rate_paise:Number(row.default_purchase_rate_paise),default_selling_rate_paise:Number(row.default_selling_rate_paise)})));
      }
      if(request.method==='POST'){
        if(!await hasPermission(db,farmer,'CROPS','create'))return error(403,'You do not have permission to manage products');
        const x=await parseBody(request),invalid=validateProduct(x);if(invalid)return error(400,invalid);
        const unit=await db.prepare("SELECT id FROM farm_units WHERE id=? AND farmer_id=? AND status='ACTIVE'").bind(Number(x.default_unit_id),farmer.id).first();if(!unit)return error(400,'Choose an active unit from this farm');
        try{const row=await db.prepare(`INSERT INTO farm_products(farmer_id,product_code,name,category,default_unit_id,default_purchase_rate_paise,default_selling_rate_paise,status) VALUES(?,?,?,?,?,?,?,?) RETURNING ${farmProductFields}`).bind(farmer.id,'P-'+token().slice(0,12).toUpperCase(),x.name.trim(),x.category,Number(x.default_unit_id),Math.round((x.default_purchase_rate||0)*100),Math.round((x.default_selling_rate||0)*100),x.status||'ACTIVE').first();return response({...row,id:String(row.id),default_unit_id:String(row.default_unit_id)},201);}
        catch(e){if(String(e).includes('UNIQUE'))return error(409,'A product with this name already exists');throw e;}
      }
    }
    const productMatch=path.match(/^\/api\/products\/(\d+)\/?$/);
    if(productMatch&&request.method==='PUT'){
      if(!await hasPermission(db,farmer,'CROPS','edit'))return error(403,'You do not have permission to edit products');
      const id=Number(productMatch[1]);if(!Number.isSafeInteger(id)||id<1)return error(400,'Invalid product id');
      const x=await parseBody(request),invalid=validateProduct(x);if(invalid)return error(400,invalid);
      const unit=await db.prepare("SELECT id FROM farm_units WHERE id=? AND farmer_id=? AND status='ACTIVE'").bind(Number(x.default_unit_id),farmer.id).first();if(!unit)return error(400,'Choose an active unit from this farm');
      try{const row=await db.prepare(`UPDATE farm_products SET name=?,category=?,default_unit_id=?,default_purchase_rate_paise=?,default_selling_rate_paise=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND farmer_id=? RETURNING ${farmProductFields}`).bind(x.name.trim(),x.category,Number(x.default_unit_id),Math.round((x.default_purchase_rate||0)*100),Math.round((x.default_selling_rate||0)*100),x.status||'ACTIVE',id,farmer.id).first();return row?response({...row,id:String(row.id),default_unit_id:String(row.default_unit_id)}):error(404,'Product not found');}
      catch(e){if(String(e).includes('UNIQUE'))return error(409,'A product with this name already exists');throw e;}
    }
    if(path==='/api/units'||path==='/api/units/'){
      if(request.method==='GET'){
        const mayRead=await hasPermission(db,farmer,'CROPS','view')||await hasPermission(db,farmer,'PURCHASE','view')||await hasPermission(db,farmer,'SALES','view');if(!mayRead)return error(403,'You do not have permission to view units');
        const status=url.searchParams.get('status');if(status&&!['ACTIVE','INACTIVE'].includes(status))return error(400,'Invalid unit status');
        const rows=await db.prepare(`SELECT ${farmUnitFields},(SELECT COUNT(*) FROM farm_products p WHERE p.farmer_id=farm_units.farmer_id AND p.default_unit_id=farm_units.id AND p.status='ACTIVE') AS active_product_count FROM farm_units WHERE farmer_id=? ${status?'AND status=?':''} ORDER BY is_standard DESC,name COLLATE NOCASE,id`).bind(...(status?[farmer.id,status]:[farmer.id])).all();
        return response(rows.results.map(row=>({...row,id:String(row.id),is_standard:Boolean(row.is_standard),conversion_numerator:Number(row.conversion_numerator),conversion_denominator:Number(row.conversion_denominator)})));
      }
      if(request.method==='POST'){
        if(!await hasPermission(db,farmer,'CROPS','create'))return error(403,'You do not have permission to manage units');
        const x=await parseBody(request),invalid=validateFarmUnit(x);if(invalid)return error(400,invalid);
        try{const row=await db.prepare(`INSERT INTO farm_units(farmer_id,unit_code,name,symbol,unit_kind,conversion_numerator,conversion_denominator) VALUES(?,?,?,?,?,?,?) RETURNING ${farmUnitFields}`).bind(farmer.id,'U-'+token().slice(0,12).toUpperCase(),x.name.trim(),x.symbol.trim(),x.unit_kind,x.conversion_numerator,x.conversion_denominator).first();return response({...row,id:String(row.id),is_standard:Boolean(row.is_standard)},201);}
        catch(e){if(String(e).includes('UNIQUE'))return error(409,'A unit with this name already exists');throw e;}
      }
    }
    const unitMatch=path.match(/^\/api\/units\/(\d+)\/?$/);
    if(unitMatch&&request.method==='PUT'){
      if(!await hasPermission(db,farmer,'CROPS','edit'))return error(403,'You do not have permission to edit units');
      const id=Number(unitMatch[1]);if(!Number.isSafeInteger(id)||id<1)return error(400,'Invalid unit id');
      const x=await parseBody(request),invalid=validateFarmUnit(x);if(invalid)return error(400,invalid);
      const existing=await db.prepare('SELECT id,is_standard FROM farm_units WHERE id=? AND farmer_id=?').bind(id,farmer.id).first();if(!existing)return error(404,'Unit not found');if(existing.is_standard)return error(400,'Standard units cannot be renamed or changed');
      if(x.status==='INACTIVE'&&await db.prepare("SELECT id FROM farm_products WHERE farmer_id=? AND default_unit_id=? AND status='ACTIVE' LIMIT 1").bind(farmer.id,id).first())return error(409,'This unit is used by an active product; change that product unit first');
      try{const row=await db.prepare(`UPDATE farm_units SET name=?,symbol=?,unit_kind=?,conversion_numerator=?,conversion_denominator=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND farmer_id=? RETURNING ${farmUnitFields}`).bind(x.name.trim(),x.symbol.trim(),x.unit_kind,x.conversion_numerator,x.conversion_denominator,x.status||'ACTIVE',id,farmer.id).first();return row?response({...row,id:String(row.id),is_standard:Boolean(row.is_standard)}):error(404,'Unit not found');}
      catch(e){if(String(e).includes('UNIQUE'))return error(409,'A unit with this name already exists');throw e;}
    }
    if (path === "/api/crops" || path === "/api/crops/") {
      if (request.method === "GET") {
        if (!await hasPermission(db,farmer,'CROPS','view') && !await hasPermission(db,farmer,'SALES','view') && !await hasPermission(db,farmer,'PURCHASE','view')) return error(403,"You do not have permission for this action");
        const kind = url.searchParams.get("kind"), status = url.searchParams.get("status");
        if (kind && !['CROP','DEPARTMENT'].includes(kind)) return error(400,"Invalid crop/department kind filter");
        if (status && !['ACTIVE','INACTIVE'].includes(status)) return error(400,"Invalid crop/department status filter");
        const clauses = ["farmer_id=?"], args = [farmer.id];
        if (kind) { clauses.push("kind=?"); args.push(kind); }
        if (status) { clauses.push("status=?"); args.push(status); }
        const result = await db.prepare("SELECT " + cropFields + " FROM crops_departments WHERE " + clauses.join(" AND ") + " ORDER BY kind,name COLLATE NOCASE,id").bind(...args).all();
        return response(result.results.map(row => ({ ...row, id: String(row.id) })));
      }
      if (request.method === "POST") {
        if (!await hasPermission(db,farmer,'CROPS','create')) return error(403,"You do not have permission for this action");
        const x = await parseBody(request), invalid = validateCropDepartment(x); if (invalid) return error(400,invalid);
        const code = (x.kind === 'CROP' ? 'C-' : 'D-') + token().slice(0,12).toUpperCase();
        let row;
        try { row = await db.prepare("INSERT INTO crops_departments(farmer_id,code,name,kind,status) VALUES(?,?,?,?,?) RETURNING " + cropFields).bind(farmer.id,code,x.name.trim(),x.kind,x.status||'ACTIVE').first(); }
        catch (e) { if (String(e).includes("UNIQUE")) return error(409,"A crop or department with this name already exists"); throw e; }
        return response({ ...row, id: String(row.id) },201);
      }
    }
    const cropMatch = path.match(/^\/api\/crops\/(\d+)\/?$/);
    if (cropMatch) {
      const id = Number(cropMatch[1]); if (!Number.isSafeInteger(id) || id < 1) return error(400,"Invalid crop/department id");
      if (request.method === "GET") {
        if (!await hasPermission(db,farmer,'CROPS','view')) return error(403,"You do not have permission for this action");
        const row = await db.prepare("SELECT " + cropFields + " FROM crops_departments WHERE id=? AND farmer_id=?").bind(id,farmer.id).first();
        return row ? response({ ...row, id: String(row.id) }) : error(404,"Crop or department not found");
      }
      if (request.method === "PUT") {
        if (!await hasPermission(db,farmer,'CROPS','edit')) return error(403,"You do not have permission for this action");
        const x = await parseBody(request), invalid = validateCropDepartment(x); if (invalid) return error(400,invalid);
        let row;
        try { row = await db.prepare("UPDATE crops_departments SET code=? || substr(code,3),name=?,kind=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND farmer_id=? RETURNING " + cropFields).bind(x.kind === 'CROP' ? 'C-' : 'D-',x.name.trim(),x.kind,x.status||'ACTIVE',id,farmer.id).first(); }
        catch (e) { if (String(e).includes("UNIQUE")) return error(409,"A crop or department with this name already exists"); throw e; }
        return row ? response({ ...row, id: String(row.id) }) : error(404,"Crop or department not found");
      }
    }
    if (path === '/api/party-ledger' && request.method === 'GET') {
      if (!await hasPermission(db,farmer,'PARTIES','view')) return error(403,'You do not have permission for this action');
      const partyId=url.searchParams.get('party_id'), side=url.searchParams.get('side');
      if (!/^\d+$/.test(partyId||'') || Number(partyId)<1 || !['CUSTOMER','VENDOR'].includes(side)) return error(400,'Choose a party and CUSTOMER or VENDOR ledger');
      const party=await db.prepare('SELECT id,name,party_type FROM parties WHERE id=? AND farmer_id=?').bind(Number(partyId),farmer.id).first();
      if(!party || !(side==='CUSTOMER'?['CUSTOMER','BOTH']:['VENDOR','BOTH']).includes(party.party_type)) return error(404,'Party or ledger not found');
      const from=url.searchParams.get('from'),to=url.searchParams.get('to');
      if(from&&!validDate(from)||to&&!validDate(to)||from&&to&&from>to)return error(400,'Choose a valid date range');
      const key=side==='CUSTOMER'?'CUSTOMER_RECEIVABLE':'VENDOR_PAYABLE';
      const rows=await db.prepare("SELECT t.id,t.transaction_number,t.transaction_date,t.transaction_type,t.status,t.reversal_of_transaction_id,t.reversed_by_transaction_id,t.description,t.reference_number,t.created_by_employee_name,COALESCE(SUM(CASE WHEN e.transaction_type='DR' THEN e.amount ELSE 0 END),0) AS debit_paise,COALESCE(SUM(CASE WHEN e.transaction_type='CR' THEN e.amount ELSE 0 END),0) AS credit_paise FROM transactions t JOIN transaction_entries e ON e.transaction_id=t.id JOIN accounts a ON a.id=e.account_id AND a.farmer_id=t.farmer_id WHERE t.farmer_id=? AND t.party_id=? AND t.status IN ('POSTED','CANCELLED') AND a.system_key=? AND (? IS NULL OR t.transaction_date>=?) AND (? IS NULL OR t.transaction_date<=?) GROUP BY t.id ORDER BY t.transaction_date,t.created_at,t.id").bind(farmer.id,Number(partyId),key,from,from,to,to).all();
      let balance=0;
      return response({party:{id:String(party.id),name:party.name,party_type:party.party_type},side,rows:rows.results.map(row=>{const debit=Number(row.debit_paise),credit=Number(row.credit_paise);balance+=side==='CUSTOMER'?debit-credit:credit-debit;return {...row,id:String(row.id),debit_paise:debit,credit_paise:credit,balance_paise:balance};})});
    }
    const reversalMatch=path.match(/^\/api\/transactions\/([^/]+)\/reverse\/?$/);
    if(reversalMatch&&request.method==='POST'){
      const originalId=decodeURIComponent(reversalMatch[1]),original=await db.prepare('SELECT * FROM transactions WHERE id=? AND farmer_id=?').bind(originalId,farmer.id).first();
      if(!original)return error(404,'Transaction not found');
      const wageLinked=await db.prepare('SELECT EXISTS(SELECT 1 FROM employee_wage_sheets WHERE farmer_id=? AND transaction_id=?) OR EXISTS(SELECT 1 FROM employee_wage_payments WHERE farmer_id=? AND transaction_id=?) AS linked').bind(farmer.id,originalId,farmer.id,originalId).first();if(wageLinked?.linked)return error(409,'Employee wage entries require a payroll-specific correction; reverse is not available for this entry yet');
      const module=['PURCHASE','SALES','PAYMENT','RECEIPT'].includes(original.transaction_type)?original.transaction_type:'ACCOUNTS';
      if(!await hasPermission(db,farmer,module,'approve'))return error(403,'You do not have permission to reverse this transaction');
      if(original.status==='CANCELLED'&&original.reversed_by_transaction_id){const prior=await db.prepare('SELECT id,transaction_number,transaction_date,status,created_by_employee_name FROM transactions WHERE id=? AND farmer_id=? AND reversal_of_transaction_id=?').bind(original.reversed_by_transaction_id,farmer.id,original.id).first();if(prior)return response({...prior,replayed:true});}
      if(original.status!=='POSTED')return error(409,'Only a posted transaction can be reversed');
      if(original.transaction_type==='REVERSAL')return error(400,'A reversal transaction cannot itself be reversed');
      const x=await parseBody(request),reason=typeof x?.reason==='string'?x.reason.trim():'';
      if(reason.length<3||reason.length>500)return error(400,'Enter a reversal reason (3 to 500 characters)');
      const isPayment=original.transaction_type==='PAYMENT',isReceipt=original.transaction_type==='RECEIPT';
      let allocationRows=[];
      if(isPayment||isReceipt){
        const table=isPayment?'payment_allocations':'receipt_allocations',revTable=isPayment?'payment_allocation_reversals':'receipt_allocation_reversals',settlementColumn=isPayment?'payment_transaction_id':'receipt_transaction_id';
        const rows=await db.prepare(`SELECT a.id,a.amount-COALESCE((SELECT SUM(x.amount) FROM ${revTable} x WHERE x.allocation_id=a.id AND x.farmer_id=a.farmer_id),0) AS remaining FROM ${table} a WHERE a.farmer_id=? AND a.${settlementColumn}=?`).bind(farmer.id,original.id).all();
        allocationRows=rows.results.filter(a=>Number(a.remaining)>0).map(a=>({id:Number(a.id),amount:Number(a.remaining)}));
      } else {
        const allocated=await db.prepare("SELECT EXISTS(SELECT 1 FROM payment_allocations a WHERE a.farmer_id=? AND a.purchase_transaction_id=? AND a.amount>COALESCE((SELECT SUM(x.amount) FROM payment_allocation_reversals x WHERE x.allocation_id=a.id AND x.farmer_id=a.farmer_id),0)) OR EXISTS(SELECT 1 FROM receipt_allocations a WHERE a.farmer_id=? AND a.sales_transaction_id=? AND a.amount>COALESCE((SELECT SUM(x.amount) FROM receipt_allocation_reversals x WHERE x.allocation_id=a.id AND x.farmer_id=a.farmer_id),0)) AS active").bind(farmer.id,original.id,farmer.id,original.id).first();
        if(allocated?.active)return error(409,'Reverse the related payment or receipt vouchers first');
      }
      const entries=await db.prepare('SELECT account_id,transaction_type,amount,description FROM transaction_entries WHERE transaction_id=? ORDER BY id').bind(original.id).all();
      if(!entries.results.length)return error(409,'Transaction has no ledger entries to reverse');
      const actor=employeeActor(farmer),reversalId=crypto.randomUUID(),day=new Date().toISOString().slice(0,10),number='REV-'+day.replaceAll('-','')+'-'+token().slice(0,8).toUpperCase();
      const statements=[db.prepare("INSERT INTO transactions(id,farmer_id,transaction_number,transaction_date,transaction_type,party_type,party_id,crop_department_id,description,reference_number,status,created_by_employee_id,created_by_employee_name,updated_by_employee_id,reversal_of_transaction_id) VALUES(?,?,?,?,'REVERSAL',?,?,?,?,?,'DRAFT',?,?,?,?)").bind(reversalId,farmer.id,number,day,original.party_type,original.party_id,original.crop_department_id,'Reversal of '+original.transaction_number+': '+reason,original.transaction_number,farmer.employee_id,actor.name,farmer.employee_id,original.id)];
      for(const entry of entries.results)statements.push(db.prepare('INSERT INTO transaction_entries(transaction_id,account_id,transaction_type,amount,description) VALUES(?,?,?,?,?)').bind(reversalId,entry.account_id,entry.transaction_type==='DR'?'CR':'DR',entry.amount,'Reversal: '+(entry.description||reason).slice(0,450)));
      statements.push(db.prepare("UPDATE transactions SET status='POSTED',updated_at=CURRENT_TIMESTAMP WHERE id=? AND farmer_id=? AND status='DRAFT'").bind(reversalId,farmer.id));
      statements.push(db.prepare("UPDATE transactions SET status='CANCELLED',reversed_by_transaction_id=?,updated_by_employee_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND farmer_id=? AND status='POSTED' AND reversed_by_transaction_id IS NULL").bind(reversalId,farmer.employee_id,original.id,farmer.id));
      for(const allocation of allocationRows){const table=isPayment?'payment_allocation_reversals':'receipt_allocation_reversals';statements.push(db.prepare(`INSERT INTO ${table}(farmer_id,allocation_id,reversal_transaction_id,amount) VALUES(?,?,?,?)`).bind(farmer.id,allocation.id,reversalId,allocation.amount));}
      try{await db.batch(statements);}catch(e){if(String(e).includes('UNIQUE')||String(e).includes('linked posted reversal')){const fresh=await db.prepare('SELECT reversed_by_transaction_id FROM transactions WHERE id=? AND farmer_id=?').bind(original.id,farmer.id).first();if(fresh?.reversed_by_transaction_id)return error(409,'Transaction was already reversed');}if(String(e).includes('reversal must exactly reverse'))return error(409,'Transaction entries changed; refresh and try again');throw e;}
      return response({id:reversalId,transaction_number:number,transaction_date:day,transaction_type:'REVERSAL',reversal_of_transaction_id:original.id,reversed_transaction_number:original.transaction_number,status:'POSTED',created_by_employee_name:actor.name},201);
    }
    if (path === '/api/reports' && request.method === 'GET') {
      if (!await hasPermission(db,farmer,'REPORTS','view')) return error(403,'You do not have permission for this action');
      const type=url.searchParams.get('type'),from=url.searchParams.get('from'),to=url.searchParams.get('to'),partyId=url.searchParams.get('party_id'),cropId=url.searchParams.get('crop_id'),employeeId=url.searchParams.get('employee_id');
      const supported=['PURCHASE_REGISTER','SALES_REGISTER','PAYMENT_REGISTER','RECEIPT_REGISTER','VENDOR_OUTSTANDING','CUSTOMER_OUTSTANDING','TRIAL_BALANCE','PROFIT_LOSS','BALANCE_SHEET','CROP_PROFITABILITY','CASH_BANK_BOOK','EMPLOYEE_ENTRIES'];
      if(!supported.includes(type))return error(400,'Choose a supported report');
      if(from&&!validDate(from)||to&&!validDate(to)||from&&to&&from>to)return error(400,'Choose a valid date range');
      for(const value of [partyId,cropId,employeeId])if(value!==null&&(!/^\d+$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)<1))return error(400,'Invalid report filter');
      if(['VENDOR_OUTSTANDING','CUSTOMER_OUTSTANDING'].includes(type)){
        const side=type==='VENDOR_OUTSTANDING'?'VENDOR':'CUSTOMER',key=side==='VENDOR'?'VENDOR_PAYABLE':'CUSTOMER_RECEIVABLE';
        const rows=await db.prepare("SELECT p.id AS party_id,p.name,p.party_type,COALESCE(SUM(CASE WHEN a.id IS NOT NULL AND e.transaction_type='DR' THEN e.amount WHEN a.id IS NOT NULL AND e.transaction_type='CR' THEN -e.amount ELSE 0 END),0) AS signed_balance_paise FROM parties p LEFT JOIN transactions t ON t.party_id=p.id AND t.farmer_id=p.farmer_id AND t.status='POSTED' AND t.transaction_date<=COALESCE(?, '9999-12-31') LEFT JOIN transaction_entries e ON e.transaction_id=t.id LEFT JOIN accounts a ON a.id=e.account_id AND a.farmer_id=p.farmer_id AND a.system_key=? WHERE p.farmer_id=? AND p.status='ACTIVE' AND p.party_type IN (?, 'BOTH') AND (? IS NULL OR p.id=?) GROUP BY p.id ORDER BY p.name COLLATE NOCASE").bind(to,key,farmer.id,side,partyId?Number(partyId):null,partyId?Number(partyId):null).all();
        return response(rows.results.map(r=>({...r,party_id:String(r.party_id),balance_paise:type==='VENDOR_OUTSTANDING'?-Number(r.signed_balance_paise):Number(r.signed_balance_paise)})).filter(r=>r.balance_paise!==0));
      }
      if(type==='TRIAL_BALANCE'){
        const rows=await db.prepare("SELECT a.id AS account_id,a.account_code,a.name,a.account_type,COALESCE(SUM(CASE WHEN t.id IS NOT NULL AND e.transaction_type='DR' THEN e.amount ELSE 0 END),0) AS debit_paise,COALESCE(SUM(CASE WHEN t.id IS NOT NULL AND e.transaction_type='CR' THEN e.amount ELSE 0 END),0) AS credit_paise FROM accounts a LEFT JOIN transaction_entries e ON e.account_id=a.id LEFT JOIN transactions t ON t.id=e.transaction_id AND t.farmer_id=a.farmer_id AND t.status='POSTED' AND (? IS NULL OR t.transaction_date>=?) AND (? IS NULL OR t.transaction_date<=?) WHERE a.farmer_id=? GROUP BY a.id ORDER BY a.account_code").bind(from,from,to,to,farmer.id).all();
        const result=rows.results.map(r=>{const net=Number(r.debit_paise)-Number(r.credit_paise);return {...r,account_id:String(r.account_id),debit_paise:Math.max(net,0),credit_paise:Math.max(-net,0)};});
        return response({rows:result,total_debit_paise:result.reduce((s,r)=>s+r.debit_paise,0),total_credit_paise:result.reduce((s,r)=>s+r.credit_paise,0)});
      }
      if(type==='PROFIT_LOSS'||type==='BALANCE_SHEET'){
        const accountType=type==='PROFIT_LOSS'?"a.account_type IN ('INCOME','EXPENSE')":"a.account_type IN ('ASSET','LIABILITY','EQUITY')",endDate=to||'9999-12-31',startDate=type==='PROFIT_LOSS'?from:null;
        const rows=await db.prepare("SELECT a.id AS account_id,a.account_code,a.name,a.account_type,COALESCE(SUM(CASE WHEN t.id IS NULL THEN 0 WHEN e.transaction_type='DR' THEN e.amount ELSE -e.amount END),0) AS debit_net_paise FROM accounts a LEFT JOIN transaction_entries e ON e.account_id=a.id LEFT JOIN transactions t ON t.id=e.transaction_id AND t.farmer_id=a.farmer_id AND t.status='POSTED' AND t.transaction_date<=? AND (? IS NULL OR t.transaction_date>=?) WHERE a.farmer_id=? AND "+accountType+" GROUP BY a.id ORDER BY a.account_code").bind(endDate,startDate,startDate,farmer.id).all();
        const result=rows.results.map(r=>{const signed=Number(r.debit_net_paise);return {...r,account_id:String(r.account_id),amount_paise:type==='PROFIT_LOSS'?(r.account_type==='EXPENSE'?signed:-signed):(r.account_type==='ASSET'?signed:-signed)};}).filter(r=>r.amount_paise!==0);
        if(type==='PROFIT_LOSS'){const income_paise=result.filter(r=>r.account_type==='INCOME').reduce((s,r)=>s+r.amount_paise,0),expense_paise=result.filter(r=>r.account_type==='EXPENSE').reduce((s,r)=>s+r.amount_paise,0);return response({rows:result,income_paise,expense_paise,profit_paise:income_paise-expense_paise,as_of:endDate});}
        const totals={ASSET:0,LIABILITY:0,EQUITY:0};for(const row of result)totals[row.account_type]+=row.amount_paise;
        return response({rows:result,totals,balance_difference_paise:totals.ASSET-totals.LIABILITY-totals.EQUITY,as_of:endDate});
      }
      if(type==='CROP_PROFITABILITY'){
        const rows=await db.prepare("WITH crop_costs AS (SELECT t.crop_department_id,SUM(CASE WHEN t.transaction_type='SALES' THEN i.line_total_paise ELSE 0 END) AS sales_paise,SUM(CASE WHEN t.transaction_type='PURCHASE' THEN i.line_total_paise ELSE 0 END) AS purchase_paise,0 AS labour_paise FROM transactions t JOIN transaction_items i ON i.transaction_id=t.id AND i.farmer_id=t.farmer_id WHERE t.farmer_id=? AND t.status='POSTED' AND t.transaction_type IN ('PURCHASE','SALES') AND (? IS NULL OR t.transaction_date>=?) AND (? IS NULL OR t.transaction_date<=?) AND (? IS NULL OR t.party_id=?) AND (? IS NULL OR t.crop_department_id=?) GROUP BY t.crop_department_id UNION ALL SELECT a.crop_department_id,0,0,SUM(a.wage_amount_paise) AS labour_paise FROM attendance_records a JOIN attendance_wage_links l ON l.farmer_id=a.farmer_id AND l.attendance_id=a.id JOIN employee_wage_sheets s ON s.farmer_id=l.farmer_id AND s.transaction_id=l.wage_sheet_transaction_id JOIN transactions wt ON wt.id=s.transaction_id AND wt.farmer_id=s.farmer_id AND wt.status='POSTED' WHERE a.farmer_id=? AND (? IS NULL OR a.attendance_date>=?) AND (? IS NULL OR a.attendance_date<=?) AND ? IS NULL AND (? IS NULL OR a.crop_department_id=?) GROUP BY a.crop_department_id) SELECT c.id AS crop_department_id,COALESCE(c.name,'सामान्य / अनिर्दिष्ट') AS crop_name,SUM(x.sales_paise) AS sales_paise,SUM(x.purchase_paise) AS purchase_paise,SUM(x.labour_paise) AS labour_paise FROM crop_costs x LEFT JOIN crops_departments c ON c.id=x.crop_department_id AND c.farmer_id=? GROUP BY x.crop_department_id ORDER BY crop_name COLLATE NOCASE").bind(farmer.id,from,from,to,to,partyId?Number(partyId):null,partyId?Number(partyId):null,cropId?Number(cropId):null,cropId?Number(cropId):null,farmer.id,from,from,to,to,partyId?Number(partyId):null,cropId?Number(cropId):null,cropId?Number(cropId):null,farmer.id).all();
        const result=rows.results.map(r=>({...r,crop_department_id:r.crop_department_id===null?null:String(r.crop_department_id),sales_paise:Number(r.sales_paise),purchase_paise:Number(r.purchase_paise),labour_paise:Number(r.labour_paise),total_cost_paise:Number(r.purchase_paise)+Number(r.labour_paise),profit_paise:Number(r.sales_paise)-Number(r.purchase_paise)-Number(r.labour_paise)}));
        return response({rows:result,sales_paise:result.reduce((s,r)=>s+r.sales_paise,0),purchase_paise:result.reduce((s,r)=>s+r.purchase_paise,0),labour_paise:result.reduce((s,r)=>s+r.labour_paise,0),profit_paise:result.reduce((s,r)=>s+r.profit_paise,0)});
      }
      const transactionType={PURCHASE_REGISTER:'PURCHASE',SALES_REGISTER:'SALES',PAYMENT_REGISTER:'PAYMENT',RECEIPT_REGISTER:'RECEIPT',EMPLOYEE_ENTRIES:null,CASH_BANK_BOOK:null}[type];
      let sql="SELECT t.id,t.transaction_number,t.transaction_date,t.transaction_type,t.party_id,p.name AS party_name,t.crop_department_id,c.name AS crop_name,t.reference_number,t.description,t.created_by_employee_id,t.created_by_employee_name,COALESCE(SUM(CASE WHEN e.transaction_type='DR' AND ("+(type==='CASH_BANK_BOOK'?"a.system_key IN ('CASH','BANK')":type==='PROFIT_LOSS'?"a.account_type IN ('INCOME','EXPENSE')":'1=1')+") THEN e.amount ELSE 0 END),0) AS debit_paise,COALESCE(SUM(CASE WHEN e.transaction_type='CR' AND ("+(type==='CASH_BANK_BOOK'?"a.system_key IN ('CASH','BANK')":type==='PROFIT_LOSS'?"a.account_type IN ('INCOME','EXPENSE')":'1=1')+") THEN e.amount ELSE 0 END),0) AS credit_paise FROM transactions t LEFT JOIN parties p ON p.id=t.party_id AND p.farmer_id=t.farmer_id LEFT JOIN crops_departments c ON c.id=t.crop_department_id AND c.farmer_id=t.farmer_id LEFT JOIN transaction_entries e ON e.transaction_id=t.id LEFT JOIN accounts a ON a.id=e.account_id AND a.farmer_id=t.farmer_id WHERE t.farmer_id=? AND t.status='POSTED' AND (? IS NULL OR t.transaction_date>=?) AND (? IS NULL OR t.transaction_date<=?) AND (? IS NULL OR t.party_id=?) AND (? IS NULL OR t.crop_department_id=?) AND (? IS NULL OR t.created_by_employee_id=?)";
      const binds=[farmer.id,from,from,to,to,partyId?Number(partyId):null,partyId?Number(partyId):null,cropId?Number(cropId):null,cropId?Number(cropId):null,employeeId?Number(employeeId):null,employeeId?Number(employeeId):null];
      if(transactionType){sql+=' AND t.transaction_type=?';binds.push(transactionType);}
      else if(type==='EMPLOYEE_ENTRIES')sql+=" AND t.created_by_employee_id IS NOT NULL";
      else if(type==='CASH_BANK_BOOK')sql+=" AND a.system_key IN ('CASH','BANK')";
      else sql+=" AND a.account_type IN ('INCOME','EXPENSE')";
      sql+=' GROUP BY t.id ORDER BY t.transaction_date DESC,t.created_at DESC LIMIT 1000';
      const rows=await db.prepare(sql).bind(...binds).all();
      return response(rows.results.map(r=>({...r,id:String(r.id),party_id:r.party_id===null?null:String(r.party_id),crop_department_id:r.crop_department_id===null?null:String(r.crop_department_id),created_by_employee_id:String(r.created_by_employee_id),debit_paise:Number(r.debit_paise),credit_paise:Number(r.credit_paise)})));
    }
    if (path === '/api/open-invoices' && request.method === 'GET') {
      const invoiceType=url.searchParams.get('type');
      if(!['PURCHASE','SALES'].includes(invoiceType)) return error(400,'Choose PURCHASE or SALES');
      const module=invoiceType==='PURCHASE'?'PAYMENT':'RECEIPT';
      if(!await hasPermission(db,farmer,module,'view')) return error(403,'You do not have permission for this action');
      const accountKey=invoiceType==='PURCHASE'?'VENDOR_PAYABLE':'CUSTOMER_RECEIVABLE';
      const entrySide=invoiceType==='PURCHASE'?'CR':'DR';
      const allocationTable=invoiceType==='PURCHASE'?'payment_allocations':'receipt_allocations';
      const invoiceColumn=invoiceType==='PURCHASE'?'purchase_transaction_id':'sales_transaction_id';
      const partyId=url.searchParams.get('party_id');
      if(partyId && (!/^\d+$/.test(partyId)||!Number.isSafeInteger(Number(partyId))||Number(partyId)<1)) return error(400,'Invalid party id');
      const reversalTable=invoiceType==='PURCHASE'?'payment_allocation_reversals':'receipt_allocation_reversals';
      const rows=await db.prepare(`SELECT t.id,t.transaction_number,t.transaction_date,t.party_id,p.name AS party_name,COALESCE((SELECT SUM(e.amount) FROM transaction_entries e JOIN accounts a ON a.id=e.account_id WHERE e.transaction_id=t.id AND a.system_key=? AND e.transaction_type=?),0)-COALESCE((SELECT SUM(x.amount) FROM ${allocationTable} x WHERE x.${invoiceColumn}=t.id),0)+COALESCE((SELECT SUM(r.amount) FROM ${reversalTable} r JOIN ${allocationTable} x ON x.id=r.allocation_id WHERE x.${invoiceColumn}=t.id),0) AS outstanding_paise FROM transactions t JOIN parties p ON p.id=t.party_id AND p.farmer_id=t.farmer_id WHERE t.farmer_id=? AND t.transaction_type=? AND t.status='POSTED' AND (? IS NULL OR t.party_id=?) ORDER BY t.transaction_date,t.created_at`).bind(accountKey,entrySide,farmer.id,invoiceType,partyId?Number(partyId):null,partyId?Number(partyId):null).all();
      return response(rows.results.filter(r=>Number(r.outstanding_paise)>0).map(r=>({...r,id:String(r.id),party_id:String(r.party_id),outstanding_paise:Number(r.outstanding_paise)})));
    }
    if(path==='/api/sales' && request.method==='GET') {
      if(!await hasPermission(db,farmer,'SALES','view'))return error(403,'You do not have permission to view sales');
      const filters=buildSalesFilter(farmer.id,url.searchParams);if(filters.error)return error(400,filters.error);
      const statusSql="CASE WHEN status='CANCELLED' THEN 'CANCELLED' WHEN total_paise-received_at_sale_paise-allocated_receipts_paise<=0 THEN 'PAID' WHEN received_at_sale_paise+allocated_receipts_paise>0 THEN 'PARTIAL' ELSE 'CREDIT' END";
      const statusWhere=filters.status?` AND (${statusSql})=?`:'';
      const binds=[...filters.binds,...(filters.status?[filters.status]:[])];
      const summary=await db.prepare(`${filters.cte} SELECT COUNT(*) AS invoice_count,COALESCE(SUM(CASE WHEN status='POSTED' THEN total_paise ELSE 0 END),0) AS total_paise,COALESCE(SUM(CASE WHEN status='POSTED' THEN received_at_sale_paise+allocated_receipts_paise ELSE 0 END),0) AS received_paise,COALESCE(SUM(CASE WHEN status='POSTED' THEN MAX(0,total_paise-received_at_sale_paise-allocated_receipts_paise) ELSE 0 END),0) AS outstanding_paise,COALESCE(SUM(CASE WHEN transaction_date=date('now','localtime') AND status='POSTED' THEN total_paise ELSE 0 END),0) AS today_paise FROM sales WHERE 1=1${statusWhere}`).bind(...binds).first();
      if(url.searchParams.get('mode')==='overview'){
        const recent=await db.prepare(`${filters.cte} SELECT sales.*,MAX(0,total_paise-received_at_sale_paise-allocated_receipts_paise) AS outstanding_paise,received_at_sale_paise+allocated_receipts_paise AS received_paise,${statusSql} AS payment_status,(SELECT GROUP_CONCAT(item_description, ', ') FROM transaction_items i WHERE i.farmer_id=? AND i.transaction_id=sales.id) AS products FROM sales WHERE 1=1${statusWhere} ORDER BY transaction_date DESC,created_at DESC LIMIT 8`).bind(...filters.binds,farmer.id,...(filters.status?[filters.status]:[])).all();
        return response({invoice_count:Number(summary.invoice_count),total_paise:Number(summary.total_paise),received_paise:Number(summary.received_paise),outstanding_paise:Number(summary.outstanding_paise),today_paise:Number(summary.today_paise),recent:recent.results.map(row=>({...row,id:String(row.id),party_id:row.party_id===null?null:String(row.party_id),total_paise:Number(row.total_paise),received_paise:Number(row.received_paise),outstanding_paise:Number(row.outstanding_paise)}))});
      }
      const pageRaw=url.searchParams.get('page')||'1',sizeRaw=url.searchParams.get('page_size')||'25';
      if(!/^\d+$/.test(pageRaw)||!/^\d+$/.test(sizeRaw)||!Number.isSafeInteger(Number(pageRaw))||!Number.isSafeInteger(Number(sizeRaw))||Number(pageRaw)<1||Number(sizeRaw)<1||Number(sizeRaw)>100)return error(400,'Invalid page settings');
      const page=Number(pageRaw),pageSize=Number(sizeRaw),offset=(page-1)*pageSize;
      const rows=await db.prepare(`${filters.cte} SELECT sales.*,MAX(0,total_paise-received_at_sale_paise-allocated_receipts_paise) AS outstanding_paise,received_at_sale_paise+allocated_receipts_paise AS received_paise,${statusSql} AS payment_status,(SELECT GROUP_CONCAT(item_description, ', ') FROM transaction_items i WHERE i.farmer_id=? AND i.transaction_id=sales.id) AS products FROM sales WHERE 1=1${statusWhere} ORDER BY transaction_date DESC,created_at DESC LIMIT ? OFFSET ?`).bind(...filters.binds,farmer.id,...(filters.status?[filters.status]:[]),pageSize,offset).all();
      return response({rows:rows.results.map(row=>({...row,id:String(row.id),party_id:row.party_id===null?null:String(row.party_id),total_paise:Number(row.total_paise),received_paise:Number(row.received_paise),outstanding_paise:Number(row.outstanding_paise)})),page,page_size:pageSize,total_count:Number(summary.invoice_count),total_pages:Math.ceil(Number(summary.invoice_count)/pageSize),total_paise:Number(summary.total_paise),received_paise:Number(summary.received_paise),outstanding_paise:Number(summary.outstanding_paise)});
    }
    const salesDetailMatch=path.match(/^\/api\/sales\/([^/]+)$/);
    if(salesDetailMatch&&request.method==='GET'){
      if(!await hasPermission(db,farmer,'SALES','view'))return error(403,'You do not have permission to view sales');
      const id=decodeURIComponent(salesDetailMatch[1]);
      const row=await db.prepare("SELECT t.id,t.transaction_number,t.transaction_date,t.transaction_type,t.status,t.party_id,p.name AS party_name,p.mobile AS party_mobile,p.address AS party_address,t.crop_department_id,c.name AS crop_name,t.description,t.reference_number,t.created_by_employee_name,t.created_at,COALESCE((SELECT SUM(e.amount) FROM transaction_entries e WHERE e.transaction_id=t.id AND e.transaction_type='CR'),0) AS total_paise,COALESCE((SELECT SUM(e.amount) FROM transaction_entries e JOIN accounts a ON a.id=e.account_id WHERE e.transaction_id=t.id AND a.system_key IN ('CASH','BANK') AND e.transaction_type='DR'),0) AS received_at_sale_paise,COALESCE((SELECT SUM(a.amount) FROM receipt_allocations a WHERE a.farmer_id=t.farmer_id AND a.sales_transaction_id=t.id),0)-COALESCE((SELECT SUM(r.amount) FROM receipt_allocation_reversals r JOIN receipt_allocations a ON a.id=r.allocation_id WHERE a.farmer_id=t.farmer_id AND a.sales_transaction_id=t.id),0) AS allocated_receipts_paise FROM transactions t LEFT JOIN parties p ON p.id=t.party_id AND p.farmer_id=t.farmer_id LEFT JOIN crops_departments c ON c.id=t.crop_department_id AND c.farmer_id=t.farmer_id WHERE t.id=? AND t.farmer_id=? AND t.transaction_type='SALES'").bind(id,farmer.id).first();
      if(!row)return error(404,'Sales invoice not found');
      const [items,receipts]=await Promise.all([
        db.prepare("SELECT i.line_number,i.item_description,i.quantity_milli,i.unit,i.rate_paise,i.line_total_paise,i.product_id,p.name AS product_name FROM transaction_items i LEFT JOIN farm_products p ON p.id=i.product_id AND p.farmer_id=i.farmer_id WHERE i.farmer_id=? AND i.transaction_id=? ORDER BY i.line_number").bind(farmer.id,id).all(),
        db.prepare("SELECT a.id,a.amount,a.created_at,t.id AS receipt_id,t.transaction_number,t.transaction_date,t.status,t.created_by_employee_name,COALESCE((SELECT SUM(r.amount) FROM receipt_allocation_reversals r WHERE r.farmer_id=a.farmer_id AND r.allocation_id=a.id),0) AS reversed_amount FROM receipt_allocations a JOIN transactions t ON t.id=a.receipt_transaction_id AND t.farmer_id=a.farmer_id WHERE a.farmer_id=? AND a.sales_transaction_id=? ORDER BY t.transaction_date,t.created_at").bind(farmer.id,id).all(),
      ]);
      const total=Number(row.total_paise),receivedNow=Number(row.received_at_sale_paise),allocated=Number(row.allocated_receipts_paise),outstanding=Math.max(0,total-receivedNow-allocated);
      return response({...row,id:String(row.id),party_id:String(row.party_id),total_paise:total,received_at_sale_paise:receivedNow,allocated_receipts_paise:allocated,received_paise:receivedNow+allocated,outstanding_paise:outstanding,payment_status:row.status==='CANCELLED'?'CANCELLED':outstanding===0?'PAID':receivedNow+allocated>0?'PARTIAL':'CREDIT',items:items.results.map(item=>({...item,quantity:Number(item.quantity_milli)/1000,rate_paise:Number(item.rate_paise),line_total_paise:Number(item.line_total_paise)})),receipts:receipts.results.map(receipt=>({...receipt,id:String(receipt.id),receipt_id:String(receipt.receipt_id),amount_paise:Number(receipt.amount),reversed_paise:Number(receipt.reversed_amount),active_amount_paise:Math.max(0,Number(receipt.amount)-Number(receipt.reversed_amount))})),edit_allowed:false});
    }
    if(path==='/api/settlements' && request.method==='GET') {
      const type=url.searchParams.get('type');
      if(!['PAYMENT','RECEIPT'].includes(type)) return error(400,'Choose PAYMENT or RECEIPT');
      if(!await hasPermission(db,farmer,type,'view')) return error(403,'You do not have permission for this action');
      const accountKey=type==='PAYMENT'?'VENDOR_PAYABLE':'CUSTOMER_RECEIVABLE', side=type==='PAYMENT'?'DR':'CR';
      const rows=await db.prepare("SELECT t.id,t.transaction_number,t.transaction_date,t.transaction_type,t.party_id,p.name AS party_name,t.reference_number,t.description,t.status,t.reversed_by_transaction_id,(SELECT r.transaction_number FROM transactions r WHERE r.id=t.reversed_by_transaction_id AND r.farmer_id=t.farmer_id) AS reversal_number,t.created_by_employee_name,COALESCE(SUM(CASE WHEN e.account_id=(SELECT id FROM accounts WHERE farmer_id=t.farmer_id AND system_key=?) AND e.transaction_type=? THEN e.amount ELSE 0 END),0) AS amount_paise FROM transactions t LEFT JOIN parties p ON p.id=t.party_id AND p.farmer_id=t.farmer_id LEFT JOIN transaction_entries e ON e.transaction_id=t.id WHERE t.farmer_id=? AND t.transaction_type=? AND t.status IN ('POSTED','CANCELLED') AND NOT EXISTS(SELECT 1 FROM employee_wage_payments wp WHERE wp.farmer_id=t.farmer_id AND wp.transaction_id=t.id) GROUP BY t.id ORDER BY t.transaction_date DESC,t.created_at DESC LIMIT 500").bind(accountKey,side,farmer.id,type).all();
      const allocations=type==='PAYMENT'?'payment_allocations':'receipt_allocations', settlementColumn=type==='PAYMENT'?'payment_transaction_id':'receipt_transaction_id', reversalAllocations=type==='PAYMENT'?'payment_allocation_reversals':'receipt_allocation_reversals';
      const result=[];
      for(const row of rows.results){const allocated=await db.prepare(`SELECT COALESCE(SUM(a.amount),0)-COALESCE((SELECT SUM(r.amount) FROM ${reversalAllocations} r JOIN ${allocations} a2 ON a2.id=r.allocation_id WHERE a2.${settlementColumn}=? AND a2.farmer_id=?),0) AS amount FROM ${allocations} a WHERE a.${settlementColumn}=? AND a.farmer_id=?`).bind(row.id,farmer.id,row.id,farmer.id).first();result.push({...row,id:String(row.id),party_id:String(row.party_id),amount_paise:Number(row.amount_paise),allocated_paise:Number(allocated?.amount||0)});}
      return response(result);
    }
    if(path==='/api/settlements' && request.method==='POST') {
      const x=await parseBody(request), type=x?.transaction_type;
      if(!['PAYMENT','RECEIPT'].includes(type)) return error(400,'transaction_type must be PAYMENT or RECEIPT');
      if(!await hasPermission(db,farmer,type,'create')) return error(403,'You do not have permission for this action');
      if(!validDate(x.transaction_date)) return error(400,'Enter a valid transaction date');
      if(!Number.isSafeInteger(Number(x.party_id))||Number(x.party_id)<1) return error(400,'Select a valid party');
      const amount=toPaise(x.amount); if(amount===null) return error(400,'Amount must be positive with at most two decimal places');
      if(!Number.isSafeInteger(Number(x.account_id))||Number(x.account_id)<1) return error(400,'Select a cash or bank account');
      if(!['CASH','UPI','BANK_TRANSFER','CHEQUE','OTHER'].includes(x.mode)) return error(400,'Choose a valid payment mode');
      if(typeof (x.reference_number||'')!=='string'||(x.reference_number||'').length>120||typeof (x.description||'')!=='string'||(x.description||'').length>1000) return error(400,'Description or reference number is too long');
      if(x.idempotency_key!==undefined&&(typeof x.idempotency_key!=='string'||x.idempotency_key.length<16||x.idempotency_key.length>120)) return error(400,'Invalid idempotency key');
      if(x.idempotency_key){const prior=await db.prepare("SELECT id,transaction_type FROM transactions WHERE farmer_id=? AND idempotency_key=?").bind(farmer.id,x.idempotency_key).first();if(prior){if(prior.transaction_type!==type)return error(409,'Idempotency key was already used for another voucher type');return response(await settlementSummary(db,farmer.id,prior.id,type,true),200);}}
      if(x.allocations!==undefined&&!Array.isArray(x.allocations))return error(400,'allocations must be a list');
      const allocations=Array.isArray(x.allocations)?x.allocations:[];
      if(allocations.length>100) return error(400,'Allocate across no more than 100 invoices at once');
      const party=await db.prepare("SELECT id,party_type FROM parties WHERE id=? AND farmer_id=?").bind(Number(x.party_id),farmer.id).first();
      if(!party||!(type==='PAYMENT'?['VENDOR','BOTH']:['CUSTOMER','BOTH']).includes(party.party_type)) return error(400,type==='PAYMENT'?'Choose an active vendor':'Choose an active customer');
      const cashAccount=await db.prepare("SELECT id,system_key FROM accounts WHERE id=? AND farmer_id=? AND status='ACTIVE' AND system_key IN ('CASH','BANK')").bind(Number(x.account_id),farmer.id).first();
      if(!cashAccount) return error(400,'Choose this farm’s active Cash or Bank account');
      if(x.mode==='CASH'&&cashAccount.system_key!=='CASH'||['BANK_TRANSFER','CHEQUE'].includes(x.mode)&&cashAccount.system_key!=='BANK')return error(400,'Choose an account that matches the payment mode');
      const controlKey=type==='PAYMENT'?'VENDOR_PAYABLE':'CUSTOMER_RECEIVABLE', invoiceType=type==='PAYMENT'?'PURCHASE':'SALES';
      const allocationTable=type==='PAYMENT'?'payment_allocations':'receipt_allocations', settlementColumn=type==='PAYMENT'?'payment_transaction_id':'receipt_transaction_id', invoiceColumn=type==='PAYMENT'?'purchase_transaction_id':'sales_transaction_id';
      let allocatedTotal=0; const allocationRows=[]; const seenInvoices=new Set();
      for(const a of allocations){
        if(!a||typeof a.invoice_id!=='string'||a.invoice_id.length>100||seenInvoices.has(a.invoice_id)) return error(400,'Each invoice can appear only once per voucher');
        seenInvoices.add(a.invoice_id);const value=toPaise(a.amount);if(value===null)return error(400,'Allocation amounts must be positive rupees with at most two decimals');
        const reversalAllocationTable=type==='PAYMENT'?'payment_allocation_reversals':'receipt_allocation_reversals';
        const invoice=await db.prepare("SELECT t.id,t.party_id,COALESCE((SELECT SUM(e.amount) FROM transaction_entries e JOIN accounts ac ON ac.id=e.account_id WHERE e.transaction_id=t.id AND ac.system_key=? AND e.transaction_type=?),0)-COALESCE((SELECT SUM(x.amount) FROM "+allocationTable+" x WHERE x."+invoiceColumn+"=t.id),0)+COALESCE((SELECT SUM(z.amount) FROM "+reversalAllocationTable+" z JOIN "+allocationTable+" x ON x.id=z.allocation_id WHERE x."+invoiceColumn+"=t.id),0) AS due FROM transactions t WHERE t.id=? AND t.farmer_id=? AND t.transaction_type=? AND t.status='POSTED'").bind(controlKey,type==='PAYMENT'?'CR':'DR',a.invoice_id,farmer.id,invoiceType).first();
        if(!invoice||invoice.party_id!==party.id)return error(400,'An invoice does not belong to this party or farm');
        if(value>Number(invoice.due))return error(400,'An allocation exceeds the invoice’s remaining balance');
        allocatedTotal+=value;if(!Number.isSafeInteger(allocatedTotal))return error(400,'Allocation total is too large');allocationRows.push({invoiceId:a.invoice_id,amount:value});
      }
      if(allocatedTotal>amount)return error(400,'Total allocations cannot exceed the voucher amount');
      const control=await db.prepare("SELECT id FROM accounts WHERE farmer_id=? AND system_key=? AND status='ACTIVE'").bind(farmer.id,controlKey).first();
      if(!control)return error(500,'Required accounting control account is unavailable');
      const actor=employeeActor(farmer),id=crypto.randomUUID(),number=(type==='PAYMENT'?'PAY':'REC')+'-'+x.transaction_date.replaceAll('-','')+'-'+token().slice(0,8).toUpperCase();
      const statements=[db.prepare("INSERT INTO transactions(id,farmer_id,transaction_number,transaction_date,transaction_type,party_type,party_id,description,reference_number,status,created_by_employee_id,created_by_employee_name,updated_by_employee_id,idempotency_key) VALUES(?,?,?,?,?,?,?,?,?,'DRAFT',?,?,?,?)").bind(id,farmer.id,number,x.transaction_date,type,type==='PAYMENT'?'VENDOR':'CUSTOMER',party.id,(x.description||'').trim(),(x.reference_number||'').trim(),farmer.employee_id,actor.name,farmer.employee_id,x.idempotency_key||null)];
      if(type==='PAYMENT'){
        statements.push(db.prepare("INSERT INTO transaction_entries(transaction_id,account_id,transaction_type,amount,description) VALUES(?,?,'DR',?,'Vendor settlement')").bind(id,control.id,amount));
        statements.push(db.prepare("INSERT INTO transaction_entries(transaction_id,account_id,transaction_type,amount,description) VALUES(?,?,'CR',?,?)").bind(id,cashAccount.id,amount,'Payment '+x.mode));
      }else{
        statements.push(db.prepare("INSERT INTO transaction_entries(transaction_id,account_id,transaction_type,amount,description) VALUES(?,?,'DR',?,?)").bind(id,cashAccount.id,amount,'Receipt '+x.mode));
        statements.push(db.prepare("INSERT INTO transaction_entries(transaction_id,account_id,transaction_type,amount,description) VALUES(?,?,'CR',?,'Customer settlement')").bind(id,control.id,amount));
      }
      statements.push(db.prepare("UPDATE transactions SET status='POSTED',updated_at=CURRENT_TIMESTAMP WHERE id=? AND farmer_id=? AND status='DRAFT'").bind(id,farmer.id));
      for(const a of allocationRows) statements.push(db.prepare(`INSERT INTO ${allocationTable}(farmer_id,${settlementColumn},${invoiceColumn},amount) VALUES(?,?,?,?)`).bind(farmer.id,id,a.invoiceId,a.amount));
      try{await db.batch(statements);}catch(e){if(String(e).includes('UNIQUE')&&x.idempotency_key){const prior=await db.prepare("SELECT id,transaction_type FROM transactions WHERE farmer_id=? AND idempotency_key=?").bind(farmer.id,x.idempotency_key).first();if(prior){if(prior.transaction_type!==type)return error(409,'Idempotency key was already used for another voucher type');return response(await settlementSummary(db,farmer.id,prior.id,type,true),200);}}if(String(e).includes('allocation is invalid'))return error(400,'An invoice balance changed; refresh and try again');throw e;}
      return response({id,transaction_number:number,transaction_date:x.transaction_date,transaction_type:type,party_id:String(party.id),amount_paise:amount,allocated_paise:allocatedTotal,unallocated_paise:amount-allocatedTotal,created_by_employee_name:actor.name,status:'POSTED'},201);
    }
    if(path==='/api/settlement-allocations'&&request.method==='POST'){
      const x=await parseBody(request);if(!x||typeof x.transaction_id!=='string'||typeof x.invoice_id!=='string')return error(400,'Select a settlement and invoice');
      if(typeof x.idempotency_key!=='string'||x.idempotency_key.length<16||x.idempotency_key.length>120)return error(400,'Invalid idempotency key');
      const tableHint=x.transaction_type==='PAYMENT'?'payment_allocations':x.transaction_type==='RECEIPT'?'receipt_allocations':null;
      if(tableHint){const old=await db.prepare(`SELECT transaction_id,invoice_id,amount FROM ${tableHint} WHERE farmer_id=? AND idempotency_key=?`).bind(farmer.id,x.idempotency_key).first();if(old){if(old.transaction_id!==x.transaction_id||old.invoice_id!==x.invoice_id)return error(409,'Idempotency key was already used for another adjustment');return response({...old,replayed:true},200);}}
      const settlement=await db.prepare("SELECT id,transaction_type,party_id FROM transactions WHERE id=? AND farmer_id=? AND status='POSTED' AND transaction_type IN ('PAYMENT','RECEIPT')").bind(x.transaction_id,farmer.id).first();
      if(!settlement)return error(404,'Settlement not found');const type=settlement.transaction_type,module=type;
      if(!await hasPermission(db,farmer,module,'create'))return error(403,'You do not have permission for this action');
      const invoiceType=type==='PAYMENT'?'PURCHASE':'SALES',table=type==='PAYMENT'?'payment_allocations':'receipt_allocations',settlementColumn=type==='PAYMENT'?'payment_transaction_id':'receipt_transaction_id',invoiceColumn=type==='PAYMENT'?'purchase_transaction_id':'sales_transaction_id';
      const invoice=await db.prepare("SELECT id,party_id FROM transactions WHERE id=? AND farmer_id=? AND transaction_type=? AND status='POSTED'").bind(x.invoice_id,farmer.id,invoiceType).first();
      if(!invoice||invoice.party_id!==settlement.party_id)return error(404,'Invoice not found for this party');const amount=toPaise(x.amount);if(amount===null)return error(400,'Amount must be positive with at most two decimal places');
      try{await db.prepare(`INSERT INTO ${table}(farmer_id,${settlementColumn},${invoiceColumn},amount,idempotency_key) VALUES(?,?,?,?,?)`).bind(farmer.id,x.transaction_id,x.invoice_id,amount,x.idempotency_key).run();}
      catch(e){if(String(e).includes('UNIQUE')){const old=await db.prepare(`SELECT ${settlementColumn} AS transaction_id,${invoiceColumn} AS invoice_id,amount FROM ${table} WHERE farmer_id=? AND idempotency_key=?`).bind(farmer.id,x.idempotency_key).first();if(old){if(old.transaction_id!==x.transaction_id||old.invoice_id!==x.invoice_id)return error(409,'Idempotency key was already used for another adjustment');return response({...old,replayed:true},200);}}if(String(e).includes('allocation is invalid'))return error(400,'Amount exceeds the remaining payment or invoice balance');throw e;}
      return response({transaction_id:x.transaction_id,invoice_id:x.invoice_id,amount_paise:amount},201);
    }
    if (path === "/api/vouchers" || path === "/api/vouchers/") {
      const type = url.searchParams.get('type');
      if (request.method === 'GET') {
        if (!['PURCHASE','SALES'].includes(type)) return error(400,"Choose PURCHASE or SALES");
        if (!await hasPermission(db,farmer,type,'view')) return error(403,"You do not have permission for this action");
      const rows = await db.prepare("SELECT t.id,t.transaction_number,t.transaction_date,t.transaction_type,t.party_id,p.name AS party_name,t.description,t.reference_number,t.status,t.reversal_of_transaction_id,t.reversed_by_transaction_id,(SELECT r.transaction_number FROM transactions r WHERE r.id=t.reversed_by_transaction_id AND r.farmer_id=t.farmer_id) AS reversal_number,t.created_by_employee_name,t.created_at,COALESCE(SUM(CASE WHEN e.transaction_type=? THEN e.amount ELSE 0 END),0) AS total_paise FROM transactions t LEFT JOIN parties p ON p.id=t.party_id AND p.farmer_id=t.farmer_id LEFT JOIN transaction_entries e ON e.transaction_id=t.id WHERE t.farmer_id=? AND t.transaction_type=? AND t.status IN ('POSTED','CANCELLED') GROUP BY t.id ORDER BY t.transaction_date DESC,t.created_at DESC LIMIT 500").bind(type==='PURCHASE'?'DR':'CR',farmer.id,type).all();
        return response(rows.results.map(row=>({...row,id:String(row.id),party_id:row.party_id===null?null:String(row.party_id),total_paise:Number(row.total_paise)})));
      }
      if (request.method === 'POST') {
        const x=await parseBody(request), type=x?.transaction_type;
        if (!['PURCHASE','SALES'].includes(type)) return error(400,"transaction_type must be PURCHASE or SALES");
        if (!await hasPermission(db,farmer,type,'create')) return error(403,"You do not have permission for this action");
        if (!validDate(x.transaction_date)) return error(400,"Enter a valid transaction date");
        if (!Number.isSafeInteger(Number(x.party_id)) || Number(x.party_id)<1) return error(400,"Select a valid party");
        if (x.crop_department_id!==undefined && x.crop_department_id!==null && (!Number.isSafeInteger(Number(x.crop_department_id)) || Number(x.crop_department_id)<1)) return error(400,"Select a valid crop or department");
        if (x.description!==undefined && (typeof x.description!=='string' || x.description.length>1000) || typeof (x.reference_number||'')!=='string' || (x.reference_number||'').length>120) return error(400,"Description or reference number is too long");
        if(x.idempotency_key!==undefined&&(typeof x.idempotency_key!=='string'||x.idempotency_key.length<16||x.idempotency_key.length>120))return error(400,'Invalid idempotency key');
      if(x.idempotency_key){const prior=await db.prepare("SELECT id,transaction_type FROM transactions WHERE farmer_id=? AND idempotency_key=?").bind(farmer.id,x.idempotency_key).first();if(prior){if(prior.transaction_type!==type)return error(409,'Idempotency key was already used for another voucher type');return response(await voucherSummary(db,farmer.id,prior.id,type,true),200);}}
        const itemError=validVoucherItems(x.items); if(itemError) return error(400,itemError);
        const party=await db.prepare("SELECT id,party_type FROM parties WHERE id=? AND farmer_id=? AND status='ACTIVE'").bind(Number(x.party_id),farmer.id).first();
        if(!party || !(type==='PURCHASE'?['VENDOR','BOTH']:['CUSTOMER','BOTH']).includes(party.party_type)) return error(400,type==='PURCHASE'?"Choose an active vendor":"Choose an active customer");
        const cropId=x.crop_department_id===undefined||x.crop_department_id===null||x.crop_department_id===''?null:Number(x.crop_department_id);
        if(cropId!==null && !await db.prepare("SELECT id FROM crops_departments WHERE id=? AND farmer_id=? AND status='ACTIVE'").bind(cropId,farmer.id).first()) return error(400,"Choose an active crop or department");
        const items=[], itemAccounts=new Map(); let total=0;
        for(let i=0;i<x.items.length;i++) {
          const item=x.items[i], qty=Math.round(item.quantity*1000), rate=toPaise(item.rate), line=Math.round(qty*rate/1000);
          let productId=null,description=item.description.trim();
          if(item.product_id!==undefined&&item.product_id!==null&&item.product_id!==''){
            productId=Number(item.product_id);if(!Number.isSafeInteger(productId)||productId<1)return error(400,'Choose a valid product');
            const product=await db.prepare("SELECT p.id,p.name,u.unit_kind FROM farm_products p JOIN farm_units u ON u.id=p.default_unit_id AND u.farmer_id=p.farmer_id WHERE p.id=? AND p.farmer_id=? AND p.status='ACTIVE' AND u.status='ACTIVE'").bind(productId,farmer.id).first();
            if(!product)return error(400,'Choose an active product from this farm');
            const selectedUnit=await db.prepare("SELECT id FROM farm_units WHERE farmer_id=? AND status='ACTIVE' AND symbol=? AND unit_kind=? LIMIT 1").bind(farmer.id,item.unit.trim(),product.unit_kind).first();
            if(!selectedUnit)return error(400,'Choose a unit compatible with the selected product');
            description=product.name;
          }
          const accountId=type==='SALES'?null:(item.account_id===undefined||item.account_id===null||item.account_id===''?null:Number(item.account_id));
          let account;
          if(type==='SALES') account=await db.prepare("SELECT id FROM accounts WHERE farmer_id=? AND system_key='CROP_SALES' AND status='ACTIVE'").bind(farmer.id).first();
          else if(accountId!==null) account=await db.prepare("SELECT id,account_type FROM accounts WHERE id=? AND farmer_id=? AND status='ACTIVE'").bind(accountId,farmer.id).first();
          else account=await db.prepare("SELECT id,account_type FROM accounts WHERE farmer_id=? AND system_key='OTHER_EXPENSE' AND status='ACTIVE'").bind(farmer.id).first();
          if(!account || (type==='PURCHASE'&&account.account_type!=='EXPENSE')) return error(400,"Choose a valid farm expense account for each purchase item");
          itemAccounts.set(String(account.id),account.id); items.push({item,description,productId,qty,rate,line,accountId:account.id}); total+=line;
        }
        const immediate=toPaise(x.amount_settled===undefined?0:x.amount_settled);
        if(x.amount_settled!==undefined && x.amount_settled!==0 && immediate===null) return error(400,"Amount paid or received must be zero or a positive rupee amount with at most two decimal places");
        const settled=immediate||0; if(settled>total) return error(400,"Amount paid or received cannot exceed the voucher total");
        const actor=employeeActor(farmer), id=crypto.randomUUID(), day=x.transaction_date.replaceAll('-',''), number=(type==='PURCHASE'?'PUR':'SAL')+'-'+day+'-'+token().slice(0,8).toUpperCase();
        const statements=[db.prepare("INSERT INTO transactions(id,farmer_id,transaction_number,transaction_date,transaction_type,party_type,party_id,crop_department_id,description,reference_number,status,created_by_employee_id,created_by_employee_name,updated_by_employee_id,idempotency_key) VALUES(?,?,?,?,?,?,?,?,?,?, 'DRAFT',?,?,?,?)").bind(id,farmer.id,number,x.transaction_date,type,type==='PURCHASE'?'VENDOR':'CUSTOMER',party.id,cropId,(x.description||'').trim(),(x.reference_number||'').trim(),farmer.employee_id,actor.name,farmer.employee_id,x.idempotency_key||null)];
        for(let i=0;i<items.length;i++) { const entry=items[i]; statements.push(db.prepare("INSERT INTO transaction_items(farmer_id,transaction_id,line_number,account_id,item_description,quantity_milli,unit,rate_paise,line_total_paise,product_id) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(farmer.id,id,i+1,entry.accountId,entry.description,entry.qty,entry.item.unit.trim(),entry.rate,entry.line,entry.productId)); }
        for(const [accountText,accountId] of itemAccounts) { const amount=items.filter(i=>String(i.accountId)===accountText).reduce((sum,i)=>sum+i.line,0); statements.push(db.prepare("INSERT INTO transaction_entries(transaction_id,account_id,transaction_type,amount,description) VALUES(?,?,?,?,?)").bind(id,accountId,type==='PURCHASE'?'DR':'CR',amount,type==='PURCHASE'?'Purchase items':'Sales items')); }
        const control=await db.prepare("SELECT id FROM accounts WHERE farmer_id=? AND system_key=? AND status='ACTIVE'").bind(farmer.id,type==='PURCHASE'?'VENDOR_PAYABLE':'CUSTOMER_RECEIVABLE').first();
        const cash=settled?await db.prepare("SELECT id FROM accounts WHERE farmer_id=? AND system_key='CASH' AND status='ACTIVE'").bind(farmer.id).first():null;
        if(!control || (settled&&!cash)) return error(500,"Required accounting accounts are unavailable");
        if(type==='PURCHASE') { if(settled) statements.push(db.prepare("INSERT INTO transaction_entries(transaction_id,account_id,transaction_type,amount,description) VALUES(?,?,'CR',?,'Paid at purchase')").bind(id,cash.id,settled)); if(total>settled) statements.push(db.prepare("INSERT INTO transaction_entries(transaction_id,account_id,transaction_type,amount,description) VALUES(?,?,'CR',?,'Vendor balance')").bind(id,control.id,total-settled)); }
        else { if(settled) statements.push(db.prepare("INSERT INTO transaction_entries(transaction_id,account_id,transaction_type,amount,description) VALUES(?,?,'DR',?,'Received at sale')").bind(id,cash.id,settled)); if(total>settled) statements.push(db.prepare("INSERT INTO transaction_entries(transaction_id,account_id,transaction_type,amount,description) VALUES(?,?,'DR',?,'Customer balance')").bind(id,control.id,total-settled)); }
        statements.push(db.prepare("UPDATE transactions SET status='POSTED',updated_at=CURRENT_TIMESTAMP WHERE id=? AND farmer_id=? AND status='DRAFT'").bind(id,farmer.id));
        try { await db.batch(statements); } catch(e) { console.error('Voucher batch failed',e); if(String(e).includes('UNIQUE')&&x.idempotency_key){const prior=await db.prepare("SELECT id,transaction_type FROM transactions WHERE farmer_id=? AND idempotency_key=?").bind(farmer.id,x.idempotency_key).first();if(prior){if(prior.transaction_type!==type)return error(409,'Idempotency key was already used for another voucher type');return response(await voucherSummary(db,farmer.id,prior.id,type,true),200);}} if(String(e).includes('UNIQUE')) return error(409,"Could not create voucher; please retry"); if(String(e).includes('party does not belong')||String(e).includes('same farmer')) return error(400,"One or more selected records are not available to this farm"); throw e; }
        return response({id,transaction_number:number,transaction_date:x.transaction_date,transaction_type:type,party_id:String(party.id),total_paise:total,amount_settled_paise:settled,balance_paise:total-settled,created_by_employee_name:actor.name,status:'POSTED'},201);
      }
    }
    if (path === "/api/transactions" || path === "/api/transactions/") {
      if (farmer.role !== 'OWNER_ADMIN') return error(403,"The legacy ledger is available only to the farm owner");
      if (request.method === "GET") {
        const clauses = ["farmer_id=?"], args = [farmer.id];
        for (const [param, sql] of [["from","date >= ?"],["to","date <= ?"],["category","category = ?"],["crop","crop = ?"]]) {
          const value = url.searchParams.get(param); if (!value) continue;
          if ((param === "from" || param === "to") && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value+"T00:00:00Z")))) return error(400,"Invalid date filter");
          clauses.push(sql); args.push(value);
        }
        const rows = await db.prepare("SELECT " + fields + " FROM legacy_transactions WHERE " + clauses.join(" AND ") + " ORDER BY date DESC,id DESC").bind(...args).all();
        return response(rows.results.map(cleanRow));
      }
      if (request.method === "POST") {
        const x = await parseBody(request), invalid = validateTransaction(x); if (invalid) return error(400,invalid);
        if (x.legacy_id !== undefined) {
          if (typeof x.legacy_id !== "string" || x.legacy_id.length < 1 || x.legacy_id.length > 100) return error(400,"Invalid legacy record id");
          await db.prepare("INSERT OR IGNORE INTO legacy_transactions(farmer_id,legacy_id,date,type,amount_cents,category,crop,paid_by_or_received_by,notes) VALUES(?,?,?,?,?,?,?,?,?)").bind(farmer.id,x.legacy_id,x.date,x.type,Math.round(x.amount*100),x.category.trim(),x.crop.trim(),x.paid_by_or_received_by.trim(),x.notes.trim()).run();
          const row = await db.prepare("SELECT " + fields + " FROM legacy_transactions WHERE farmer_id=? AND legacy_id=?").bind(farmer.id,x.legacy_id).first();
          return response(cleanRow(row),201);
        }
        const row = await db.prepare("INSERT INTO legacy_transactions(farmer_id,date,type,amount_cents,category,crop,paid_by_or_received_by,notes) VALUES(?,?,?,?,?,?,?,?) RETURNING " + fields).bind(farmer.id,x.date,x.type,Math.round(x.amount*100),x.category.trim(),x.crop.trim(),x.paid_by_or_received_by.trim(),x.notes.trim()).first();
        return response(cleanRow(row),201);
      }
    }
    const match = path.match(/^\/api\/transactions\/(\d+)\/?$/);
    if (match) {
      const id = Number(match[1]); if (!Number.isSafeInteger(id) || id < 1) return error(400,"Invalid transaction id");
      if (request.method === "PUT") {
        const x = await parseBody(request), invalid = validateTransaction(x); if (invalid) return error(400,invalid);
        const row = await db.prepare("UPDATE legacy_transactions SET date=?,type=?,amount_cents=?,category=?,crop=?,paid_by_or_received_by=?,notes=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND farmer_id=? RETURNING " + fields).bind(x.date,x.type,Math.round(x.amount*100),x.category.trim(),x.crop.trim(),x.paid_by_or_received_by.trim(),x.notes.trim(),id,farmer.id).first();
        return row ? response(cleanRow(row)) : error(404,"Transaction not found");
      }
      if (request.method === "DELETE") {
        const result = await db.prepare("DELETE FROM legacy_transactions WHERE id=? AND farmer_id=?").bind(id,farmer.id).run();
        return result.meta.changes ? new Response(null,{status:204}) : error(404,"Transaction not found");
      }
    }
    return error(404,"Not found");
  } catch (e) {
    if (["Expected application/json","Invalid JSON request","Request body is too large"].includes(e.message)) return error(400,e.message);
    console.error("API request failed",e);
    return error(500,"The request could not be completed");
  }
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname.startsWith("/api/")) return api(request,env);
    return env.ASSETS.fetch(request);
  }
};
