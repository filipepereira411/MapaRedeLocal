"use strict";

(function () {
  const ENDPOINT = "https://api.openai.com/v1/chat/completions";
  const LS_KEY = "mapa_rede_ia_key_sessao";

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  document.addEventListener("DOMContentLoaded", () => {
    const chat = document.getElementById("ia-chat");
    const form = document.getElementById("ia-form");
    const txt = document.getElementById("ia-texto");
    const enviar = document.getElementById("ia-enviar");
    const chaveEl = document.getElementById("ia-chave");
    const modeloEl = document.getElementById("ia-modelo");
    const systemEl = document.getElementById("ia-system");
    const lembrar = document.getElementById("ia-lembrar");
    const estado = document.getElementById("ia-estado");
    const msg = document.getElementById("ia-msg");
    if (!chat) return;

    let historico = [];

    // carregar chave apenas da sessão, se o utilizador tiver marcado "lembrar"
    try {
      const guardada = sessionStorage.getItem(LS_KEY);
      if (guardada) { chaveEl.value = guardada; lembrar.checked = true; }
    } catch {}

    lembrar.addEventListener("change", () => {
      try {
        if (lembrar.checked) sessionStorage.setItem(LS_KEY, chaveEl.value.trim());
        else sessionStorage.removeItem(LS_KEY);
      } catch {}
    });
    chaveEl.addEventListener("change", () => {
      try { if (lembrar.checked) sessionStorage.setItem(LS_KEY, chaveEl.value.trim()); } catch {}
    });

    function bolha(papel, texto) {
      const div = document.createElement("div");
      div.className = "ia-bolha " + (papel === "user" ? "utilizador" : "assistente");
      div.textContent = papel === "user" ? "Tu: " : "IA: ";
      const span = document.createElement("span");
      span.textContent = texto;
      div.appendChild(span);
      chat.appendChild(div);
      chat.scrollTop = chat.scrollHeight;
      return div;
    }

    function mostrarMsg(texto, tipo) {
      msg.textContent = texto;
      msg.className = "msg " + (tipo || "");
    }

    document.getElementById("ia-limpar").addEventListener("click", () => {
      historico = [];
      chat.innerHTML = '<p class="nota">Conversa limpa.</p>';
      mostrarMsg("", "");
    });

    chat.innerHTML = '<p class="nota">Cola a tua chave OpenAI e escreve uma mensagem. Nada é enviado sem chave.</p>';

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const chave = chaveEl.value.trim();
      const pergunta = txt.value.trim();
      if (!pergunta) return;
      if (!chave) { mostrarMsg("Cola primeiro a tua chave API OpenAI (sk-...).", "erro"); return; }
      if (lembrar.checked) { try { sessionStorage.setItem(LS_KEY, chave); } catch {} }

      const mensagens = [];
      const system = systemEl.value.trim();
      if (system) mensagens.push({ role: "system", content: system });
      for (const m of historico) mensagens.push({ role: m.role, content: m.content });
      mensagens.push({ role: "user", content: pergunta });

      bolha("user", pergunta);
      txt.value = "";
      enviar.disabled = true;
      estado.textContent = "A chamar a OpenAI...";
      mostrarMsg("", "");
      const respostaBolha = bolha("assistente", "...");

      try {
        const res = await fetch(ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json", "Authorization": "Bearer " + chave },
          body: JSON.stringify({ model: modeloEl.value, messages: mensagens, temperature: 0.7 })
        });
        const dados = await res.json().catch(() => ({}));
        if (!res.ok) {
          const detalhe = dados && dados.error && dados.error.message ? dados.error.message : `HTTP ${res.status}`;
          throw new Error(detalhe);
        }
        const texto = dados.choices && dados.choices[0] && dados.choices[0].message && dados.choices[0].message.content;
        if (!texto) throw new Error("Resposta vazia da API.");
        respostaBolha.lastChild.textContent = texto;
        historico.push({ role: "user", content: pergunta }, { role: "assistant", content: texto });
        if (historico.length > 20) historico = historico.slice(-20);
        estado.textContent = "Pronto";
      } catch (err) {
        respostaBolha.remove();
        estado.textContent = "Erro";
        mostrarMsg("Erro: " + err.message, "erro");
      } finally {
        enviar.disabled = false;
      }
    });
  });
})();
