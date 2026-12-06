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
  return await db.prepare("SELECT f.id,f.name,f.email FROM sessions s JOIN farmers f ON f.id=s.farmer_id WHERE s.token_hash=? AND s.expires_at>?").bind(await sha256(found[1]), new Date().toISOString()).first();
}
async function newSession(db, farmerId) {
  const value = token(), expires = new Date(Date.now() + SESSION_SECONDS * 1000).toISOString();
  await db.prepare("INSERT INTO sessions(token_hash,farmer_id,expires_at) VALUES(?,?,?)").bind(await sha256(value), farmerId, expires).run();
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
      const session = await newSession(db, inserted.meta.last_row_id);
      return response({ farmer: { id: String(inserted.meta.last_row_id), name, email } },201,{"Set-Cookie":cookie(session,SESSION_SECONDS)});
    }
    if (request.method === "POST" && path === "/api/auth/login") {
      const x = await parseBody(request), email = typeof x.email === "string" ? x.email.trim().toLowerCase() : "";
      if (!validEmail(email) || typeof x.password !== "string" || x.password.length > 128) return error(400,"Enter a valid email and password");
      const farmer = await db.prepare("SELECT id,name,email,password_salt,password_hash FROM farmers WHERE email=?").bind(email).first();
      const salt = farmer ? Uint8Array.from(atob(farmer.password_salt), c => c.charCodeAt(0)) : new Uint8Array(16);
      const candidate = await passwordHash(x.password,salt);
      if (!farmer || candidate !== farmer.password_hash) return error(401,"Email or password is incorrect");
      const session = await newSession(db,farmer.id);
      return response({ farmer: { id:String(farmer.id),name:farmer.name,email:farmer.email } },200,{"Set-Cookie":cookie(session,SESSION_SECONDS)});
    }
    if (request.method === "POST" && path === "/api/auth/logout") {
      const found = request.headers.get("Cookie")?.match(/(?:^|;\s*)farm_session=([^;]+)/);
      if (found) await db.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await sha256(found[1])).run();
      return response({ok:true},200,{"Set-Cookie":cookie("",0)});
    }
    if (request.method === "GET" && path === "/api/auth/me") {
      const farmer = await getFarmer(request,db);
      return farmer ? response({farmer:{id:String(farmer.id),name:farmer.name,email:farmer.email}}) : error(401,"Please sign in");
    }
    const farmer = await getFarmer(request,db);
    if (!farmer) return error(401,"Please sign in");
    if (path === "/api/transactions" || path === "/api/transactions/") {
      if (request.method === "GET") {
        const clauses = ["farmer_id=?"], args = [farmer.id];
        for (const [param, sql] of [["from","date >= ?"],["to","date <= ?"],["category","category = ?"],["crop","crop = ?"]]) {
          const value = url.searchParams.get(param); if (!value) continue;
          if ((param === "from" || param === "to") && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value+"T00:00:00Z")))) return error(400,"Invalid date filter");
          clauses.push(sql); args.push(value);
        }
        const rows = await db.prepare("SELECT " + fields + " FROM transactions WHERE " + clauses.join(" AND ") + " ORDER BY date DESC,id DESC").bind(...args).all();
        return response(rows.results.map(cleanRow));
      }
      if (request.method === "POST") {
        const x = await parseBody(request), invalid = validateTransaction(x); if (invalid) return error(400,invalid);
        if (x.legacy_id !== undefined) {
          if (typeof x.legacy_id !== "string" || x.legacy_id.length < 1 || x.legacy_id.length > 100) return error(400,"Invalid legacy record id");
          await db.prepare("INSERT OR IGNORE INTO transactions(farmer_id,legacy_id,date,type,amount_cents,category,crop,paid_by_or_received_by,notes) VALUES(?,?,?,?,?,?,?,?,?)").bind(farmer.id,x.legacy_id,x.date,x.type,Math.round(x.amount*100),x.category.trim(),x.crop.trim(),x.paid_by_or_received_by.trim(),x.notes.trim()).run();
          const row = await db.prepare("SELECT " + fields + " FROM transactions WHERE farmer_id=? AND legacy_id=?").bind(farmer.id,x.legacy_id).first();
          return response(cleanRow(row),201);
        }
        const row = await db.prepare("INSERT INTO transactions(farmer_id,date,type,amount_cents,category,crop,paid_by_or_received_by,notes) VALUES(?,?,?,?,?,?,?,?) RETURNING " + fields).bind(farmer.id,x.date,x.type,Math.round(x.amount*100),x.category.trim(),x.crop.trim(),x.paid_by_or_received_by.trim(),x.notes.trim()).first();
        return response(cleanRow(row),201);
      }
    }
    const match = path.match(/^\/api\/transactions\/(\d+)\/?$/);
    if (match) {
      const id = Number(match[1]); if (!Number.isSafeInteger(id) || id < 1) return error(400,"Invalid transaction id");
      if (request.method === "PUT") {
        const x = await parseBody(request), invalid = validateTransaction(x); if (invalid) return error(400,invalid);
        const row = await db.prepare("UPDATE transactions SET date=?,type=?,amount_cents=?,category=?,crop=?,paid_by_or_received_by=?,notes=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND farmer_id=? RETURNING " + fields).bind(x.date,x.type,Math.round(x.amount*100),x.category.trim(),x.crop.trim(),x.paid_by_or_received_by.trim(),x.notes.trim(),id,farmer.id).first();
        return row ? response(cleanRow(row)) : error(404,"Transaction not found");
      }
      if (request.method === "DELETE") {
        const result = await db.prepare("DELETE FROM transactions WHERE id=? AND farmer_id=?").bind(id,farmer.id).run();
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
