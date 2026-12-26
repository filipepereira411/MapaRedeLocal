"use strict";

(function () {
  const LS_USERS = "mapa_rede_users_v1";
  const LS_DEVICES = "mapa_rede_devices_v1";
  const LS_SESSION = "mapa_rede_session_v1";
  const LS_2FA = "mapa_rede_2fa_v1";
  const CENTRAL_TEL = "+351928037083";
  const CENTRAL_WA = "https://wa.me/351928037083";
  const CENTRAL_EMAIL = "filipepereira8708311@hotmail.com";
  let CANAL = null;
  try { if (typeof BroadcastChannel !== "undefined") CANAL = new BroadcastChannel("mapa_rede_local_sync"); } catch {}

  function sincronizar() { if (CANAL) CANAL.postMessage({ tipo: "sync", quando: Date.now() }); }
  window.addEventListener("storage", (e) => {
    if (e.key && e.key.startsWith("mapa_rede_")) window.dispatchEvent(new CustomEvent("mapa-rede:alterado"));
  });
  if (CANAL) CANAL.addEventListener("message", () => window.dispatchEvent(new CustomEvent("mapa-rede:alterado")));

  // Deteção automática do gateway a partir do browser (sem valores fixos).
  // O browser não expõe a tabela de rotas; testamos os gateways comuns da LAN
  // com um pedido de imagem com timeout curto e ficamos com o que responder.
  // no-cors: resposta opaca = host respondeu; rejeicao = inacessivel/bloqueado
  async function sondarIp(ip, timeoutMs) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const t = setTimeout(() => ctrl && ctrl.abort(), timeoutMs || 700);
    try {
      await fetch(`http://${ip}/favicon.ico?_=${Date.now()}`, { mode: "no-cors", cache: "no-store", signal: ctrl ? ctrl.signal : undefined });
      return true;
    } catch { return false; }
    finally { clearTimeout(t); }
  }

  function podeSondar() { return location.protocol === "http:" || location.protocol === "file:"; }

  async function detetarGateway() {
    if (!podeSondar()) return { estado: "indisponivel", ip: null, base: null };
    const candidatos = ["192.168.1.254", "192.168.1.1", "192.168.0.1", "192.168.0.254", "10.0.0.1", "10.1.1.1", "172.16.0.1"];
    for (const ip of candidatos) {
      if (await sondarIp(ip, 700)) return { estado: "detetado", ip, base: ip.replace(/\.\d+$/, "") };
    }
    return { estado: "nao-encontrado", ip: null, base: null };
  }

  // Varrimento manual da sub-rede detetada (sem exploração: só verifica resposta HTTP)
  async function varrerRede() {
    if (!podeSondar()) return { ok: false, motivo: "O browser em HTTPS bloqueia sondar IPs da LAN. Abre o ficheiro local (file://) ou um servidor http:// para varrer." };
    const gw = await detetarGateway();
    const base = gw.base || "192.168.1";
    const ips = [];
    for (let n = 1; n <= 254; n++) ips.push(`${base}.${n}`);
    const encontrados = [];
    let idx = 0;
    const workers = Array.from({ length: 12 }, async () => {
      while (idx < ips.length) {
        const ip = ips[idx++];
        if (await sondarIp(ip, 450)) encontrados.push(ip);
      }
    });
    await Promise.all(workers);
    return { ok: true, base, gateway: gw, ips: encontrados.sort((a, b) => Number(a.split(".").pop()) - Number(b.split(".").pop())) };
  }

  function lerLS(chave, fallback) { try { return JSON.parse(localStorage.getItem(chave)) ?? fallback; } catch { return fallback; } }
  function escreverLS(chave, valor) { try { localStorage.setItem(chave, JSON.stringify(valor)); } catch {} }
  function uid() { return (crypto.randomUUID ? crypto.randomUUID() : "id-" + Math.random().toString(16).slice(2) + Date.now().toString(16)); }
  function agora() { return new Date().toISOString(); }

  async function hashTexto(texto) {
    const data = new TextEncoder().encode(String(texto));
    const buf = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  // --- backend local (fallback estático / Vercel, sem server.js) ---
  const localApi = {
    async registo(body) {
      let { nome, username, passe, palavraRecuperacao } = body || {};
      nome = String(nome || "").trim().slice(0, 80);
      username = String(username || "").trim().toLowerCase();
      passe = String(passe || "");
      const palavra = String(palavraRecuperacao || "").trim().toLowerCase();
      if (!nome) throw new Error("Nome obrigatório.");
      if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) throw new Error("Username inválido (3-32, letras/números/._-).");
      if (passe.length < 6) throw new Error("Passe deve ter pelo menos 6 caracteres.");
      if (palavra.length < 3) throw new Error("Palavra de recuperação obrigatória (mín. 3 caracteres).");
      const users = lerLS(LS_USERS, []);
      if (users.some((u) => u.username === username)) throw new Error("Username já existe.");
      const canal = ["wa", "email", "sms"].includes(body.canal2fa) ? body.canal2fa : "wa";
      const contacto = String(body.contacto || "").trim().slice(0, 120) || (canal === "email" ? CENTRAL_EMAIL : CENTRAL_TEL);
      const user = { id: uid(), nome, username, perfil: users.length === 0 ? "admin" : "cliente", passeHash: await hashTexto(passe), recHash: await hashTexto(palavra), contacto, canal2fa: canal, criadoEm: agora() };
      users.push(user); escreverLS(LS_USERS, users); sincronizar();
      return { ok: true, utilizador: limparUser(user) };
    },
    async login({ username, passe }) {
      username = String(username || "").trim().toLowerCase();
      const users = lerLS(LS_USERS, []);
      const user = users.find((u) => u.username === username);
      if (!user || user.passeHash !== await hashTexto(String(passe || ""))) throw new Error("Credenciais inválidas.");
      const sessao = { userId: user.id, exp: Date.now() + 1000 * 60 * 60 * 8 };
      escreverLS(LS_SESSION, sessao); sincronizar();
      return { ok: true, utilizador: limparUser(user) };
    },
    async logout() { localStorage.removeItem(LS_SESSION); sincronizar(); return { ok: true }; },
    async esqueci({ username, palavraRecuperacao, novaPasse }) {
      username = String(username || "").trim().toLowerCase();
      const palavra = String(palavraRecuperacao || "").trim().toLowerCase();
      const nova = String(novaPasse || "");
      if (nova.length < 6) throw new Error("Nova passe deve ter pelo menos 6 caracteres.");
      const users = lerLS(LS_USERS, []);
      const user = users.find((u) => u.username === username);
      if (!user || user.recHash !== await hashTexto(palavra)) throw new Error("Username ou palavra de recuperação inválida.");
      user.passeHash = await hashTexto(nova); escreverLS(LS_USERS, users); sincronizar();
      return { ok: true };
    },
    async eu() {
      const s = lerLS(LS_SESSION, null);
      if (!s || s.exp < Date.now()) { localStorage.removeItem(LS_SESSION); throw new Error("Não autenticado."); }
      const user = lerLS(LS_USERS, []).find((u) => u.id === s.userId);
      if (!user) { localStorage.removeItem(LS_SESSION); throw new Error("Não autenticado."); }
      return { utilizador: limparUser(user) };
    },
    async rede() {
      const gw = await detetarGateway();
      const interfaces = [
        { nome: "Origem desta página", endereco: location.host || "(ficheiro local)", interno: false, mac: "" },
        { nome: "Loopback", endereco: "127.0.0.1", interno: true, mac: "" }
      ];
      if (gw.ip) interfaces.push({ nome: "Gateway detetado automaticamente", endereco: gw.ip, interno: false, mac: "" });
      let nota = "Modo estático: deteção automática do browser (sem servidor). MAC não é necessário. Usa «Varrer rede» para descobrir dispositivos na sub-rede.";
      if (gw.estado === "indisponivel") nota += " Gateway: o browser em HTTPS não permite sondar IPs da LAN (limitação do browser).";
      else if (gw.estado === "nao-encontrado") nota += " Gateway: não respondeu aos endereços comuns testados.";
      return { hostname: location.hostname || "(local)", interfaces, gateway: gw, nota };
    },
    async listarDispositivos() {
      let dispositivos = lerLS(LS_DEVICES, null);
      if (!dispositivos) {
        dispositivos = [
          { id: uid(), nome: "Gateway FGW (router)", ip: "192.168.1.254", mac: "", tipo: "router", notas: "Gateway predefinido", criadoPor: "sistema", criadoEm: agora(), atualizadoEm: agora() },
          { id: uid(), nome: "Este PC (Wi-Fi)", ip: "192.168.1.88", mac: "", tipo: "pc", notas: "DESKTOP-FSK7C12", criadoPor: "sistema", criadoEm: agora(), atualizadoEm: agora() },
          { id: uid(), nome: "Radmin VPN (este PC)", ip: "26.22.143.196", mac: "", tipo: "outro", notas: "Interface Radmin VPN", criadoPor: "sistema", criadoEm: agora(), atualizadoEm: agora() }
        ];
        escreverLS(LS_DEVICES, dispositivos);
      }
      return { dispositivos };
    },
    async criarDispositivo(body, eu) {
      if (eu.perfil !== "admin") throw new Error("Apenas admin.");
      const nome = String(body.nome || "").trim().slice(0, 80);
      if (!nome) throw new Error("Nome obrigatório.");
      const dispositivos = lerLS(LS_DEVICES, []);
      const disp = { id: uid(), nome, ip: String(body.ip || "").trim().slice(0, 64), mac: String(body.mac || "").trim().slice(0, 32), tipo: String(body.tipo || "outro").trim().slice(0, 40), notas: String(body.notas || "").trim().slice(0, 300), criadoPor: eu.username, criadoEm: agora(), atualizadoEm: agora() };
      dispositivos.push(disp); escreverLS(LS_DEVICES, dispositivos); sincronizar();
      return { ok: true, dispositivo: disp };
    },
    async editarDispositivo(id, body, eu) {
      if (eu.perfil !== "admin") throw new Error("Apenas admin.");
      const dispositivos = lerLS(LS_DEVICES, []);
      const d = dispositivos.find((x) => x.id === id);
      if (!d) throw new Error("Não encontrado.");
      if (typeof body.nome === "string") d.nome = body.nome.trim().slice(0, 80);
      if (typeof body.ip === "string") d.ip = body.ip.trim().slice(0, 64);
      if (typeof body.mac === "string") d.mac = body.mac.trim().slice(0, 32);
      if (typeof body.tipo === "string") d.tipo = body.tipo.trim().slice(0, 40);
      if (typeof body.notas === "string") d.notas = body.notas.trim().slice(0, 300);
      d.atualizadoEm = agora(); escreverLS(LS_DEVICES, dispositivos); sincronizar();
      return { ok: true, dispositivo: d };
    },
    async apagarDispositivo(id, eu) {
      if (eu.perfil !== "admin") throw new Error("Apenas admin.");
      let dispositivos = lerLS(LS_DEVICES, []);
      const antes = dispositivos.length;
      dispositivos = dispositivos.filter((x) => x.id !== id);
      if (dispositivos.length === antes) throw new Error("Não encontrado.");
      escreverLS(LS_DEVICES, dispositivos); sincronizar();
      return { ok: true };
    },
  };

  function limparUser(u) { return { id: u.id, nome: u.nome, username: u.username, perfil: u.perfil, criadoEm: u.criadoEm }; }

  // ---- 2FA sem APIs: código local + envio pelo próprio utilizador ----
  function gerarCodigo() {
    const nums = new Uint32Array(1);
    crypto.getRandomValues(nums);
    return String(100000 + (nums[0] % 900000));
  }
  function link2fa(canal, contacto, codigo, username) {
    const texto = `MapaRedeLocal: código 2FA ${codigo} para ${username} (válido 5 min). Não partilhes.`;
    if (canal === "email") return `mailto:${encodeURIComponent(contacto || CENTRAL_EMAIL)}?subject=${encodeURIComponent("Código 2FA · MapaRedeLocal")}&body=${encodeURIComponent(texto)}`;
    if (canal === "sms") return `sms:${encodeURIComponent(contacto || CENTRAL_TEL)}?body=${encodeURIComponent(texto)}`;
    const numero = String(contacto || CENTRAL_TEL).replace(/[^\d]/g, "");
    return `${CENTRAL_WA.replace(/\d+$/, numero)}?text=${encodeURIComponent(texto)}`;
  }

  async function iniciar2faLocal({ username, passe }) {
    username = String(username || "").trim().toLowerCase();
    const users = lerLS(LS_USERS, []);
    const user = users.find((u) => u.username === username);
    if (!user || user.passeHash !== await hashTexto(String(passe || ""))) throw new Error("Credenciais inválidas.");
    const codigo = gerarCodigo();
    const pendente = { userId: user.id, username, codigo, canal: user.canal2fa || "wa", contacto: user.contacto || "", exp: Date.now() + 5 * 60 * 1000 };
    escreverLS(LS_2FA, pendente); sincronizar();
    const contactoWa = user.contacto && /^\+?\d[\d\s()-]+$/.test(user.contacto) ? user.contacto : CENTRAL_TEL;
    const contactoEmail = user.contacto && user.contacto.includes("@") ? user.contacto : CENTRAL_EMAIL;
    return {
      ok: true, canal: pendente.canal, contacto: pendente.contacto, código: codigo,
      links: {
        wa: link2fa("wa", contactoWa, codigo, username),
        email: link2fa("email", contactoEmail, codigo, username),
        sms: link2fa("sms", contactoWa, codigo, username),
      }
    };
  }

  async function confirmar2faLocal({ username, passe, codigo }) {
    const p = lerLS(LS_2FA, null);
    if (!p || p.username !== String(username || "").trim().toLowerCase() || !p.codigo || p.exp < Date.now()) throw new Error("Código expirado. Pede um novo.");
    if (String(codigo || "").trim() !== p.codigo) throw new Error("Código incorrecto.");
    localStorage.removeItem(LS_2FA); sincronizar();
    return localApi.login({ username, passe });
  }

  let usarLocal = false;
  async function api(url, opcoes) {
    // 2FA é sempre local (sem servidor/API paga)
    if (url.startsWith("/api/auth/2fa/")) return apiLocal(url, opcoes);
    if (usarLocal || location.protocol === "file:") return apiLocal(url, opcoes);
    try {
      const res = await fetch(url, { headers: { "Content-Type": "application/json", ...(opcoes && opcoes.headers) }, ...opcoes });
      const texto = await res.text();
      let dados = {};
      try { dados = texto ? JSON.parse(texto) : {}; } catch { dados = { erro: texto || "Resposta inválida." }; }
      if (!res.ok) throw new Error(dados.erro || "Erro no pedido.");
      return dados;
    } catch (err) {
      // fallback para modo estático (Vercel sem server.js)
      if (err instanceof TypeError || /Failed to fetch|NetworkError|404/i.test(err.message)) {
        usarLocal = true;
        return apiLocal(url, opcoes);
      }
      throw err;
    }
  }

  async function apiLocal(url, opcoes) {
    const method = ((opcoes && opcoes.method) || "GET").toUpperCase();
    const body = opcoes && opcoes.body ? JSON.parse(opcoes.body) : {};
    const eu = await localApi.eu().catch(() => null);
    if (url === "/api/auth/registo" && method === "POST") return localApi.registo(body);
    if (url === "/api/auth/2fa/iniciar" && method === "POST") return iniciar2faLocal(body);
    if (url === "/api/auth/2fa/confirmar" && method === "POST") return confirmar2faLocal(body);
    if (url === "/api/auth/login" && method === "POST") return localApi.login(body);
    if (url === "/api/auth/logout" && method === "POST") return localApi.logout();
    if (url === "/api/auth/esqueci" && method === "POST") return localApi.esqueci(body);
    if (url === "/api/auth/eu" && method === "GET") return localApi.eu();
    if (!eu) throw new Error("Autenticação necessária.");
    if (url === "/api/rede" && method === "GET") return localApi.rede();
    if (url === "/api/dispositivos" && method === "GET") return localApi.listarDispositivos();
    if (url === "/api/dispositivos" && method === "POST") return localApi.criarDispositivo(body, eu.utilizador);
    const m = url.match(/^\/api\/dispositivos\/(.+)$/);
    if (m && method === "PUT") return localApi.editarDispositivo(m[1], body, eu.utilizador);
    if (m && method === "DELETE") return localApi.apagarDispositivo(m[1], eu.utilizador);
    throw new Error("Rota não encontrada.");
  }

  function mostrarMsg(el, texto, tipo) {
    if (!el) return;
    el.textContent = texto;
    el.className = "msg " + (tipo || "");
  }

  /* ---------- Página de autenticação ---------- */
  function initAuth() {
    const abas = Array.from(document.querySelectorAll("[data-aba]"));
    const paineis = Array.from(document.querySelectorAll("[data-painel]"));
    const msg = document.getElementById("msg");
    if (!abas.length) return;

    function mostrarAba(nome) {
      abas.forEach((a) => { const on = a.dataset.aba === nome; a.classList.toggle("ativa", on); a.setAttribute("aria-selected", on ? "true" : "false"); });
      paineis.forEach((p) => p.classList.toggle("escondido", p.dataset.painel !== nome));
      mostrarMsg(msg, "", "");
    }
    abas.forEach((a) => a.addEventListener("click", () => mostrarAba(a.dataset.aba)));

    api("/api/auth/eu").then(() => { window.location.href = "app.html"; }).catch(() => {});

    let pendente2fa = null;
    const form2fa = document.getElementById("form-2fa");
    const info2fa = document.getElementById("2fa-info");

    document.getElementById("form-login").addEventListener("submit", async (e) => {
      e.preventDefault();
      mostrarMsg(msg, "A verificar...", "");
      const fd = new FormData(e.target);
      const credenciais = { username: fd.get("username"), passe: fd.get("passe") };
      try {
        pendente2fa = await api("/api/auth/2fa/iniciar", { method: "POST", body: JSON.stringify(credenciais) });
        info2fa.textContent = `2.º passo · código ${pendente2fa.código} (válido 5 min). Escolhe WhatsApp (+351928037083 / wa.me/351928037083), Email (filipepereira8708311@hotmail.com) ou SMS (+351928037083) e envia a mensagem.`;
        form2fa.dataset.username = credenciais.username;
        form2fa.dataset.passe = credenciais.passe;
        mostrarAba("2fa");
        mostrarMsg(msg, "", "");
      } catch (err) { mostrarMsg(msg, err.message, "erro"); }
    });

    form2fa.querySelectorAll("[data-canal2fa]").forEach((b) => b.addEventListener("click", () => {
      const link = pendente2fa && pendente2fa.links && pendente2fa.links[b.dataset.canal2fa];
      if (link) window.open(link, "_blank", "noopener");
      else mostrarMsg(msg, "Gera primeiro um código no 1.º passo.", "erro");
    }));
    document.getElementById("btn-2fa-voltar").addEventListener("click", () => mostrarAba("login"));

    form2fa.addEventListener("submit", async (e) => {
      e.preventDefault();
      mostrarMsg(msg, "A confirmar código...", "");
      const fd = new FormData(form2fa);
      try {
        await api("/api/auth/2fa/confirmar", { method: "POST", body: JSON.stringify({
          username: form2fa.dataset.username, passe: form2fa.dataset.passe, codigo: fd.get("codigo"),
        }) });
        window.location.href = "app.html";
      } catch (err) { mostrarMsg(msg, err.message, "erro"); }
    });

    document.getElementById("form-registo").addEventListener("submit", async (e) => {
      e.preventDefault();
      mostrarMsg(msg, "A criar conta...", "");
      const fd = new FormData(e.target);
      try {
        const r = await api("/api/auth/registo", { method: "POST", body: JSON.stringify({
          nome: fd.get("nome"), username: fd.get("username"), passe: fd.get("passe"), palavraRecuperacao: fd.get("palavraRecuperacao"),
          contacto: fd.get("contacto"), canal2fa: fd.get("canal2fa"),
        }) });
        mostrarMsg(msg, `Conta criada (${r.utilizador.perfil}). Agora entra.`, "ok");
        e.target.reset();
        mostrarAba("login");
      } catch (err) { mostrarMsg(msg, err.message, "erro"); }
    });

    document.getElementById("form-esqueci").addEventListener("submit", async (e) => {
      e.preventDefault();
      mostrarMsg(msg, "A repor passe...", "");
      const fd = new FormData(e.target);
      try {
        await api("/api/auth/esqueci", { method: "POST", body: JSON.stringify({
          username: fd.get("username"), palavraRecuperacao: fd.get("palavraRecuperacao"), novaPasse: fd.get("novaPasse"),
        }) });
        mostrarMsg(msg, "Passe reposta. Já podes entrar.", "ok");
        e.target.reset();
        mostrarAba("login");
      } catch (err) { mostrarMsg(msg, err.message, "erro"); }
    });
  }

  /* ---------- Página da app ---------- */
  function initApp() {
    const info = document.getElementById("utilizador-info");
    const logout = document.getElementById("btn-logout");
    const redeInfo = document.getElementById("rede-info");
    const corpo = document.getElementById("tabela-corpo");
    const form = document.getElementById("form-dispositivo");
    const adminBar = document.getElementById("admin-bar");
    const btnNovo = document.getElementById("btn-novo");
    const btnCancelar = document.getElementById("btn-cancelar");
    const msg = document.getElementById("msg-app");
    const contagem = document.getElementById("contagem");
    const btnVarrer = document.getElementById("btn-varrer");
    if (!corpo) return;

    let eu = null;

    function escapeHtml(s) {
      return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    }

    async function carregarEu() {
      const r = await api("/api/auth/eu");
      eu = r.utilizador;
      info.innerHTML = `<strong>${escapeHtml(eu.nome)}</strong> (@${escapeHtml(eu.username)}) <span class="badge ${eu.perfil === "admin" ? "admin" : ""}">${escapeHtml(eu.perfil)}</span>`;
      const admin = eu.perfil === "admin";
      adminBar.classList.toggle("escondido", !admin);
    }

    async function carregarRede() {
      redeInfo.innerHTML = "<span class='nota'>A carregar...</span>";
      try {
        const r = await api("/api/rede");
        redeInfo.innerHTML = `<div class="iface"><div class="nome">Origem</div><div class="ip">${escapeHtml(r.hostname)}</div><div class="meta">Página atual</div></div>` +
          r.interfaces.map((i) => `
            <div class="iface">
              <div class="nome">${escapeHtml(i.nome)} ${i.interno ? "(interno)" : ""}</div>
              <div class="ip">${escapeHtml(i.endereco)}</div>
              ${i.mac ? `<div class="meta">MAC: ${escapeHtml(i.mac)}</div>` : ""}
            </div>`).join("") +
          (r.nota ? `<p class="nota" style="grid-column:1/-1">${escapeHtml(r.nota)}</p>` : "");
      } catch (err) { redeInfo.innerHTML = `<span class="msg erro">${escapeHtml(err.message)}</span>`; }
    }

    async function carregarDispositivos() {
      try {
        const r = await api("/api/dispositivos");
        const lista = r.dispositivos || [];
        contagem.textContent = `${lista.length} dispositivo(s)`;
        if (!lista.length) {
          corpo.innerHTML = `<tr><td colspan="7" class="vazio">Nenhum dispositivo mapeado. ${eu && eu.perfil === "admin" ? "Adiciona o primeiro." : "Pede a um admin para adicionar."}</td></tr>`;
          return;
        }
        corpo.innerHTML = lista.map((d) => `
          <tr>
            <td>${escapeHtml(d.nome)}</td>
            <td><code>${escapeHtml(d.ip || "-")}</code></td>
            <td><code>${escapeHtml(d.mac || "-")}</code></td>
            <td><span class="pill">${escapeHtml(d.tipo || "outro")}</span></td>
            <td>${escapeHtml(d.notas || "")}</td>
            <td>${escapeHtml((d.atualizadoEm || "").replace("T", " ").slice(0, 19))}</td>
            <td class="acoes-linha">
              <button class="botao pequeno" data-acessar="${d.id}">Acessar</button>
              ${eu && eu.perfil === "admin" ? `
              <button class="botao pequeno" data-editar="${d.id}">Editar</button>
              <button class="botao pequeno perigo" data-apagar="${d.id}">Apagar</button>` : ""}
            </td>
          </tr>`).join("");

        corpo.querySelectorAll("[data-acessar]").forEach((b) => b.addEventListener("click", () => {
          const d = lista.find((x) => x.id === b.dataset.acessar);
          if (!d || !d.ip) { mostrarMsg(msg, "Este dispositivo não tem IP para aceder.", "erro"); return; }
          window.open(`http://${encodeURI(d.ip)}/`, "_blank", "noopener");
        }));
        corpo.querySelectorAll("[data-editar]").forEach((b) => b.addEventListener("click", () => {
          const d = lista.find((x) => x.id === b.dataset.editar);
          if (!d) return;
          form.classList.remove("escondido");
          document.getElementById("form-titulo").textContent = "Editar dispositivo";
          form.nome.value = d.nome; form.ip.value = d.ip || ""; form.mac.value = d.mac || "";
          form.tipo.value = d.tipo || "outro"; form.notas.value = d.notas || ""; document.getElementById("disp-id").value = d.id;
        }));
        corpo.querySelectorAll("[data-apagar]").forEach((b) => b.addEventListener("click", async () => {
          if (!confirm("Apagar este dispositivo do mapa?")) return;
          try { await api(`/api/dispositivos/${b.dataset.apagar}`, { method: "DELETE" }); mostrarMsg(msg, "Dispositivo apagado.", "ok"); carregarDispositivos(); }
          catch (err) { mostrarMsg(msg, err.message, "erro"); }
        }));
      } catch (err) { mostrarMsg(msg, err.message, "erro"); }
    }

    logout.addEventListener("click", async () => { try { await api("/api/auth/logout", { method: "POST" }); } catch {} window.location.href = "index.html"; });
    document.getElementById("btn-rede").addEventListener("click", carregarRede);
    btnVarrer.addEventListener("click", async () => {
      if (!eu || eu.perfil !== "admin") { mostrarMsg(msg, "Apenas admin pode varrer a rede.", "erro"); return; }
      mostrarMsg(msg, "A varrer a sub-rede...", "");
      btnVarrer.disabled = true;
      try {
        const r = await varrerRede();
        if (!r.ok) { mostrarMsg(msg, r.motivo, "erro"); return; }
        const dispositivos = lerLS(LS_DEVICES, []);
        let novos = 0;
        for (const ip of r.ips) {
          if (dispositivos.some((d) => d.ip === ip)) continue;
          dispositivos.push({ id: uid(), nome: `Dispositivo ${ip}`, ip, mac: "", tipo: "outro", notas: "Detetado por varrimento", criadoPor: eu.username, criadoEm: agora(), atualizadoEm: agora() });
          novos++;
        }
        if (novos) { escreverLS(LS_DEVICES, dispositivos); sincronizar(); }
        await carregarDispositivos();
        mostrarMsg(msg, `Sub-rede ${r.base}.x: ${r.ips.length} resposta(s), ${novos} novo(s) dispositivo(s).`, "ok");
      } catch (err) { mostrarMsg(msg, err.message, "erro"); }
      finally { btnVarrer.disabled = false; }
    });
    btnNovo.addEventListener("click", () => { form.reset(); document.getElementById("disp-id").value = ""; document.getElementById("form-titulo").textContent = "Adicionar dispositivo (admin)"; form.classList.remove("escondido"); });
    btnCancelar.addEventListener("click", () => { form.classList.add("escondido"); form.reset(); });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const corpoReq = { nome: fd.get("nome"), ip: fd.get("ip"), mac: fd.get("mac"), tipo: fd.get("tipo"), notas: fd.get("notas") };
      const id = fd.get("id");
      try {
        if (id) await api(`/api/dispositivos/${id}`, { method: "PUT", body: JSON.stringify(corpoReq) });
        else await api("/api/dispositivos", { method: "POST", body: JSON.stringify(corpoReq) });
        form.classList.add("escondido"); form.reset(); mostrarMsg(msg, "Guardado.", "ok"); carregarDispositivos();
      } catch (err) { mostrarMsg(msg, err.message, "erro"); }
    });

    window.addEventListener("mapa-rede:alterado", () => {
      carregarEu().catch(() => { window.location.href = "index.html"; });
      carregarDispositivos();
    });

    (async () => {
      try { await carregarEu(); await carregarRede(); await carregarDispositivos(); }
      catch { window.location.href = "index.html"; }
    })();
  }

  document.addEventListener("DOMContentLoaded", () => {
    initAuth();
    initApp();
  });
})();
