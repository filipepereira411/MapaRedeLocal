# MapaRedeLocal

App de **inventário / mapeamento de rede local** (manual e seguro), **só HTML/CSS/JS**, sem servidor nem dependências.

## Funcionalidades

- **Login / logout / registo / esqueci-me da passe** (reposição com palavra de recuperação definida no registo).
- **2FA em 3 canais, sem APIs pagas**: código de 6 dígitos gerado no browser, enviado pelo próprio utilizador via **WhatsApp (`wa.me/351928037083`)**, **Email (`mailto:filipepereira8708311@hotmail.com`)** ou **SMS (`sms:+351928037083`)**; válido 5 minutos.
- **Perfis**: `admin` e `cliente`. O primeiro utilizador registado torna-se **admin**; os seguintes ficam **cliente**.
- **Admin**: adicionar, editar e apagar dispositivos do mapa. **Cliente**: consultar o mapa.
- **MAC opcional**; gateway detetado automaticamente quando o browser permite (em `http:`; em HTTPS o browser não permite sondar IPs da LAN).
- **Sincronização automática** entre separadores via `BroadcastChannel` + evento `storage` (mudanças aparecem ao vivo).
- **Sem scan/probe** a outros dispositivos; apenas inventário manual e deteção do gateway.

## Central de contacto (2FA)

| Canal | Destino |
| --- | --- |
| Telefone / SMS | `+351928037083` |
| WhatsApp | `https://wa.me/351928037083` |
| Email | `filipepereira8708311@hotmail.com` |

No registo podes indicar outro contacto; se deixares vazio, usa o central acima.

## Segurança / privacidade

- Sem dependências, sem servidor, sem APIs externas pagas.
- Passwords e palavra de recuperação com `SHA-256` (`crypto.subtle`) no browser.
- Dados em `localStorage` deste browser (`mapa_rede_*`).
- Sem scanning de rede, sem exploração, sem envio de dados para fora (só abres a app de mensagens escolhida).

## Publicar / abrir

Estático: abrir `index.html` ou publicar a pasta (Vercel: `vercel --prod --yes`).
Opcionalmente existe `server.js` (Node sem dependências) para API local + `data/*.json`, mas **não é necessário**.

## Estrutura

```text
MapaRedeLocal/
├── index.html          # login / 2FA / registo / esqueci-me da passe
├── app.html            # mapa (protegido)
├── css/estilo.css
├── js/app.js
├── vercel.json         # publica só HTML/CSS/JS
├── server.js           # opcional, excluído do deploy estático
├── package.json
└── data/               # opcional, criado pelo server.js (ignorado)
```
