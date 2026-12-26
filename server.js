"use strict";

/* ==========================================================================
   MapaRedeLocal — servidor Node sem dependências
   - Auth: registo/login/logout/esqueci-me da passe (palavra de recuperação)
   - Perfis: admin e cliente (o primeiro registo vira admin)
   - Dispositivos: inventário/mapa manual da rede local (CRUD admin, leitura auth)
   - Info de rede: apenas interfaces locais do próprio servidor (os.networkInterfaces)
   - Sem scan/probe a IPs externos. Persistência local em data/*.json.
   ========================================================================== */

const http = require("node:http");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");

const ROOT = __dirname;
const DATA = path.join(ROOT, "data");
const USERS_FILE = path.join(DATA, "utilizadores.json");
const DEVICES_FILE = path.join(DATA, "dispositivos.json");
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "127.0.0.1";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

const SESSOES = new Map(); // token -> { userId, exp }

function agora() { return new Date().toISOString(); }
function uid() { return crypto.randomBytes(16).toString("hex"); }

async function garantirData() {
  await fsp.mkdir(DATA, { recursive: true });
  if (!fs.existsSync(USERS_FILE)) await fsp.writeFile(USERS_FILE, "[]", "utf8");
  if (!fs.existsSync(DEVICES_FILE)) await fsp.writeFile(DEVICES_FILE, "[]", "utf8");
}
async function lerJson(file) {
  try { return JSON.parse(await fsp.readFile(file, "utf8")); } catch { return []; }
}
async function escreverJson(file, data) {
  const tmp = file + ".tmp";
  await fsp.writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
  await fsp.rename(tmp, file);
}

function hashSegredo(segredo, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(segredo, salt, 64, (err, key) => err ? reject(err) : resolve(key.toString("hex")));
  });
}
async function criarHash(segredo) {
  const salt = crypto.randomBytes(16).toString("hex");
  return { salt, hash: await hashSegredo(segredo, salt) };
}
async function verificarHash(segredo, salt, hash) {
  const novo = await hashSegredo(segredo, salt);
  const a = Buffer.from(novo, "hex");
  const b = Buffer.from(hash, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function limparUser(u) {
  return { id: u.id, nome: u.nome, username: u.username, perfil: u.perfil, criadoEm: u.criadoEm };
}
function tokenReq(req) {
  const cookie = req.headers.cookie || "";
  const m = cookie.match(/(?:^|;\s*)sessao=([^;]+)/);
  if (m) return decodeURIComponent(m[1]);
  const auth = req.headers.authorization || "";
  if (auth.startsWith("Bearer ")) return auth.slice(7);
  return null;
}
async function utilizadorAtual(req) {
  const token = tokenReq(req);
  if (!token) return null;
  const s = SESSOES.get(token);
  if (!s || s.exp < Date.now()) { SESSOES.delete(token); return null; }
  const users = await lerJson(USERS_FILE);
  const u = users.find((x) => x.id === s.userId);
  return u ? { token, sessao: s, user: u } : null;
}

function enviar(res, codigo, corpo, headers) {
  const buf = Buffer.isBuffer(corpo) ? corpo : Buffer.from(String(corpo));
  res.writeHead(codigo, { "Content-Length": buf.length, ...headers });
  res.end(buf);
}
function json(res, codigo, obj, extra) {
  enviar(res, codigo, JSON.stringify(obj), { "Content-Type": "application/json; charset=utf-8", ...extra });
}
function texto(res, codigo, msg) { enviar(res, codigo, msg, { "Content-Type": "text/plain; charset=utf-8" }); }

async function lerBody(req, limite) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (c) => { raw += c; if (raw.length > limite) { req.destroy(); reject(new Error("Body demasiado grande.")); } });
    req.on("end", () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(new Error("JSON inválido.")); }
    });
    req.on("error", reject);
  });
}

function validarUsername(v) { return typeof v === "string" && /^[a-zA-Z0-9_.-]{3,32}$/.test(v); }
function validarPasse(v) { return typeof v === "string" && v.length >= 6 && v.length <= 128; }

async function handleApi(req, res, pathname) {
  // ---- AUTH ----
  if (pathname === "/api/auth/registo" && req.method === "POST") {
    const body = await lerBody(req, 4096);
    const nome = typeof body.nome === "string" ? body.nome.trim().slice(0, 80) : "";
    const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
    const passe = body.passe;
    const palavra = typeof body.palavraRecuperacao === "string" ? body.palavraRecuperacao.trim() : "";
    if (!nome) return json(res, 400, { erro: "Nome obrigatório." });
    if (!validarUsername(username)) return json(res, 400, { erro: "Username inválido (3-32, letras/números/._-)." });
    if (!validarPasse(passe)) return json(res, 400, { erro: "Passe deve ter pelo menos 6 caracteres." });
    if (palavra.length < 3) return json(res, 400, { erro: "Palavra de recuperação obrigatória (mín. 3 caracteres)." });
    const users = await lerJson(USERS_FILE);
    if (users.some((u) => u.username === username)) return json(res, 409, { erro: "Username já existe." });
    const passeHash = await criarHash(passe);
    const recHash = await criarHash(palavra.toLowerCase());
    const user = {
      id: uid(), nome, username,
      perfil: users.length === 0 ? "admin" : "cliente",
      passeSalt: passeHash.salt, passeHash: passeHash.hash,
      recSalt: recHash.salt, recHash: recHash.hash,
      criadoEm: agora(),
    };
    users.push(user);
    await escreverJson(USERS_FILE, users);
    return json(res, 201, { ok: true, utilizador: limparUser(user) });
  }

  if (pathname === "/api/auth/login" && req.method === "POST") {
    const body = await lerBody(req, 4096);
    const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
    const passe = typeof body.passe === "string" ? body.passe : "";
    const users = await lerJson(USERS_FILE);
    const user = users.find((u) => u.username === username);
    if (!user || !(await verificarHash(passe, user.passeSalt, user.passeHash))) {
      return json(res, 401, { erro: "Credenciais inválidas." });
    }
    const token = crypto.randomBytes(24).toString("hex");
    SESSOES.set(token, { userId: user.id, exp: Date.now() + 1000 * 60 * 60 * 8 });
    return json(res, 200, { ok: true, utilizador: limparUser(user) }, {
      "Set-Cookie": `sessao=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800`,
    });
  }

  if (pathname === "/api/auth/logout" && req.method === "POST") {
    const token = tokenReq(req);
    if (token) SESSOES.delete(token);
    return json(res, 200, { ok: true }, { "Set-Cookie": "sessao=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0" });
  }

  if (pathname === "/api/auth/esqueci" && req.method === "POST") {
    const body = await lerBody(req, 4096);
    const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
    const palavra = typeof body.palavraRecuperacao === "string" ? body.palavraRecuperacao.trim().toLowerCase() : "";
    const novaPasse = body.novaPasse;
    if (!validarPasse(novaPasse)) return json(res, 400, { erro: "Nova passe deve ter pelo menos 6 caracteres." });
    const users = await lerJson(USERS_FILE);
    const user = users.find((u) => u.username === username);
    if (!user || !(await verificarHash(palavra, user.recSalt, user.recHash))) {
      return json(res, 401, { erro: "Username ou palavra de recuperação inválida." });
    }
    const passeHash = await criarHash(novaPasse);
    user.passeSalt = passeHash.salt;
    user.passeHash = passeHash.hash;
    await escreverJson(USERS_FILE, users);
    return json(res, 200, { ok: true });
  }

  if (pathname === "/api/auth/eu" && req.method === "GET") {
    const auth = await utilizadorAtual(req);
    if (!auth) return json(res, 401, { erro: "Não autenticado." });
    return json(res, 200, { utilizador: limparUser(auth.user) });
  }

  // ---- DADOS (autenticado) ----
  const auth = await utilizadorAtual(req);
  if (!auth) return json(res, 401, { erro: "Autenticação necessária." });

  if (pathname === "/api/rede" && req.method === "GET") {
    const interfaces = [];
    for (const [nome, lista] of Object.entries(os.networkInterfaces())) {
      for (const info of lista || []) {
        if (info.family === "IPv4") interfaces.push({ nome, endereco: info.address, interno: info.internal, mac: info.mac });
      }
    }
    return json(res, 200, { hostname: os.hostname(), interfaces, nota: "Apenas interfaces locais deste PC. Sem scan a outros IPs." });
  }

  if (pathname === "/api/dispositivos" && req.method === "GET") {
    const dispositivos = await lerJson(DEVICES_FILE);
    return json(res, 200, { dispositivos });
  }

  if (pathname === "/api/dispositivos" && req.method === "POST") {
    if (auth.user.perfil !== "admin") return json(res, 403, { erro: "Apenas admin." });
    const body = await lerBody(req, 8192);
    const nome = typeof body.nome === "string" ? body.nome.trim().slice(0, 80) : "";
    const ip = typeof body.ip === "string" ? body.ip.trim().slice(0, 64) : "";
    if (!nome) return json(res, 400, { erro: "Nome obrigatório." });
    const dispositivos = await lerJson(DEVICES_FILE);
    const disp = {
      id: uid(), nome, ip,
      mac: typeof body.mac === "string" ? body.mac.trim().slice(0, 32) : "",
      tipo: typeof body.tipo === "string" ? body.tipo.trim().slice(0, 40) : "outro",
      notas: typeof body.notas === "string" ? body.notas.trim().slice(0, 300) : "",
      criadoPor: auth.user.username, criadoEm: agora(), atualizadoEm: agora(),
    };
    dispositivos.push(disp);
    await escreverJson(DEVICES_FILE, dispositivos);
    return json(res, 201, { ok: true, dispositivo: disp });
  }

  const mDisp = pathname.match(/^\/api\/dispositivos\/([a-f0-9]+)$/);
  if (mDisp) {
    const id = mDisp[1];
    if (req.method === "PUT") {
      if (auth.user.perfil !== "admin") return json(res, 403, { erro: "Apenas admin." });
      const body = await lerBody(req, 8192);
      const dispositivos = await lerJson(DEVICES_FILE);
      const d = dispositivos.find((x) => x.id === id);
      if (!d) return json(res, 404, { erro: "Não encontrado." });
      if (typeof body.nome === "string") d.nome = body.nome.trim().slice(0, 80);
      if (typeof body.ip === "string") d.ip = body.ip.trim().slice(0, 64);
      if (typeof body.mac === "string") d.mac = body.mac.trim().slice(0, 32);
      if (typeof body.tipo === "string") d.tipo = body.tipo.trim().slice(0, 40);
      if (typeof body.notas === "string") d.notas = body.notas.trim().slice(0, 300);
      d.atualizadoEm = agora();
      await escreverJson(DEVICES_FILE, dispositivos);
      return json(res, 200, { ok: true, dispositivo: d });
    }
    if (req.method === "DELETE") {
      if (auth.user.perfil !== "admin") return json(res, 403, { erro: "Apenas admin." });
      let dispositivos = await lerJson(DEVICES_FILE);
      const antes = dispositivos.length;
      dispositivos = dispositivos.filter((x) => x.id !== id);
      if (dispositivos.length === antes) return json(res, 404, { erro: "Não encontrado." });
      await escreverJson(DEVICES_FILE, dispositivos);
      return json(res, 200, { ok: true });
    }
  }

  return json(res, 404, { erro: "Rota não encontrada." });
}

function cabecalhosSeguranca(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; base-uri 'self'; form-action 'self'");
}

async function servirEstatico(req, res, pathname) {
  if (req.method !== "GET" && req.method !== "HEAD") return texto(res, 405, "Método não permitido.");
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return texto(res, 400, "Pedido inválido."); }
  if (rel === "/") rel = "/index.html";
  const permitido = new Set(["/index.html", "/app.html", "/css/estilo.css", "/js/app.js"]);
  if (!permitido.has(rel)) return texto(res, 404, "Não encontrado.");
  const file = path.resolve(ROOT, rel.replace(/^\/+/, ""));
  if (!file.startsWith(ROOT + path.sep)) return texto(res, 403, "Acesso negado.");
  let stat;
  try { stat = await fsp.stat(file); } catch { return texto(res, 404, "Não encontrado."); }
  if (!stat.isFile()) return texto(res, 404, "Não encontrado.");
  const ext = path.extname(file).toLowerCase();
  res.setHeader("Content-Type", MIME[ext] || "application/octet-stream");
  res.setHeader("Content-Length", stat.size);
  res.setHeader("Cache-Control", ext === ".html" ? "no-cache" : "public, max-age=3600");
  if (req.method === "HEAD") { res.writeHead(200); return res.end(); }
  res.writeHead(200);
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  cabecalhosSeguranca(res);
  let url;
  try { url = new URL(req.url, `http://${req.headers.host || "localhost"}`); } catch { return texto(res, 400, "Pedido inválido."); }
  try {
    if (url.pathname.startsWith("/api/")) return await handleApi(req, res, url.pathname);
    return await servirEstatico(req, res, url.pathname);
  } catch (err) {
    console.error("[erro]", err);
    if (!res.headersSent) json(res, 500, { erro: "Erro interno." });
    else res.end();
  }
});

function ipsLocais() {
  const out = [];
  for (const lista of Object.values(os.networkInterfaces())) {
    for (const i of lista || []) if (i.family === "IPv4" && !i.internal) out.push(i.address);
  }
  return out;
}

garantirData().then(() => {
  server.listen(PORT, HOST, () => {
    console.log(`MapaRedeLocal em http://${HOST}:${PORT}`);
    if (HOST === "0.0.0.0") for (const ip of ipsLocais()) console.log(`  rede local: http://${ip}:${PORT}`);
  });
}).catch((err) => { console.error("Falha ao iniciar:", err); process.exit(1); });
