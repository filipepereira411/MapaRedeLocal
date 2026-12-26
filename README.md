# MapaRedeLocal

App de **inventário / mapeamento de rede local** (manual e seguro), **só HTML**: cada página (`index.html`, `app.html`, `ia.html`) é autocontida (CSS e JS embutidos), sem servidor, sem ficheiros externos e sem dependências.

## Funcionalidades

- **Login / logout / registo / esqueci-me da passe** (reposição com palavra de recuperação definida no registo).
- **2FA em 3 canais, sem APIs pagas**: código de 6 dígitos gerado no browser, enviado pelo próprio utilizador via **WhatsApp (`wa.me/351928037083`)**, **Email (`mailto:filipepereira8708311@hotmail.com`)** ou **SMS (`sms:+351928037083`)**; válido 5 minutos.
- **Perfis**: `admin` e `cliente`. O primeiro utilizador registado torna-se **admin**; os seguintes ficam **cliente**.
- **Admin**: adicionar, editar e apagar dispositivos do mapa. **Cliente**: consultar o mapa.
- **MAC opcional**; gateway detetado automaticamente quando o browser permite (em `http:` ou `file:`; em HTTPS o browser bloqueia sondar IPs da LAN).
- **Opções por dispositivo**: `Acessar` (abre `http://IP/`), `Editar` e `Apagar` (admin).
- **«Varrer rede»** (admin): sonda a sub-rede detetada (`1..254`) e adiciona os IPs que respondem ao mapa automaticamente; apenas verifica resposta HTTP, sem exploração.
- **Sincronização automática** entre separadores via `BroadcastChannel` + evento `storage` (mudanças aparecem ao vivo).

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
- Sem exploração e sem envio de dados para fora (só abres a app de mensagens escolhida). O varrimento é manual e só deteta respostas HTTP na sub-rede local.

## Publicar / abrir

Estático: abrir `index.html` diretamente (`file:///.../MapaRedeLocal/index.html`) ou publicar a pasta (Vercel: `vercel --prod --yes`).
Em `file://` ou `http://` todas as opções funcionam: **Acessar**, **Editar**, **Apagar** e **Varrer rede**. Em HTTPS (Vercel) o browser bloqueia o varrimento da LAN, mas o inventário, login e 2FA funcionam normalmente.
Opcionalmente existe `server.js` (Node sem dependências) para API local + `data/*.json`, mas **não é necessário**.

## Estrutura

```text
MapaRedeLocal/
├── index.html          # login / 2FA / registo / esqueci-me da passe (autocontida)
├── app.html            # mapa (protegido, autocontida)
├── ia.html             # chat OpenAI / ChatGPT API (autocontida)
├── vercel.json         # publica só *.html
├── css/, js/           # cópias de referência (não usadas pelas páginas)
├── server.js           # opcional, excluído do deploy estático
├── package.json
└── data/               # opcional, criado pelo server.js (ignorado)
```
