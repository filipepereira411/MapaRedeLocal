"use strict";

(function () {
  async function api(url, opcoes) {
    const res = await fetch(url, {
      headers: { "Content-Type": "application/json", ...(opcoes && opcoes.headers) },
      ...opcoes,
    });
    const texto = await res.text();
    let dados = {};
    try { dados = texto ? JSON.parse(texto) : {}; } catch { dados = { erro: texto || "Resposta inválida." }; }
    if (!res.ok) throw new Error(dados.erro || "Erro no pedido.");
    return dados;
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

    // se já autenticado, ir para app
    api("/api/auth/eu").then(() => { window.location.href = "app.html"; }).catch(() => {});

    document.getElementById("form-login").addEventListener("submit", async (e) => {
      e.preventDefault();
      mostrarMsg(msg, "A entrar...", "");
      const fd = new FormData(e.target);
      try {
        await api("/api/auth/login", { method: "POST", body: JSON.stringify({ username: fd.get("username"), passe: fd.get("passe") }) });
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
    const thAcoes = document.getElementById("th-acoes");
    if (!corpo) return;

    let eu = null;

    async function carregarEu() {
      const r = await api("/api/auth/eu");
      eu = r.utilizador;
      info.innerHTML = `<strong>${escapeHtml(eu.nome)}</strong> (@${escapeHtml(eu.username)}) <span class="badge ${eu.perfil === "admin" ? "admin" : ""}">${escapeHtml(eu.perfil)}</span>`;
      const admin = eu.perfil === "admin";
      adminBar.classList.toggle("escondido", !admin);
      thAcoes.classList.toggle("escondido", !admin);
    }

    function escapeHtml(s) {
      return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    }

    async function carregarRede() {
      redeInfo.innerHTML = "<span class='nota'>A carregar...</span>";
      try {
        const r = await api("/api/rede");
        redeInfo.innerHTML = `<div class="iface"><div class="nome">Hostname</div><div class="ip">${escapeHtml(r.hostname)}</div><div class="meta">Este computador (servidor)</div></div>` +
          r.interfaces.map((i) => `
            <div class="iface">
              <div class="nome">${escapeHtml(i.nome)} ${i.interno ? "(interno)" : ""}</div>
              <div class="ip">${escapeHtml(i.endereco)}</div>
              <div class="meta">MAC: ${escapeHtml(i.mac || "-")}</div>
            </div>`).join("");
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
            ${eu && eu.perfil === "admin" ? `<td class="acoes-linha">
              <button class="botao pequeno" data-editar="${d.id}">Editar</button>
              <button class="botao pequeno perigo" data-apagar="${d.id}">Apagar</button>
            </td>` : ""}
          </tr>`).join("");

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

    logout.addEventListener("click", async () => { await api("/api/auth/logout", { method: "POST" }); window.location.href = "index.html"; });
    document.getElementById("btn-rede").addEventListener("click", carregarRede);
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
