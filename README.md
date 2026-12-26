# MapaRedeLocal

App de inventário / mapeamento de rede local (manual e seguro), **apenas HTML**, sem servidor nem dependências.

## Funcionalidades

- Login / logout / registo / esqueci-me da senha (reposição com palavra de recuperação definida no registo). **Entrada única**, sem 2FA.
- Perfis: `admin` e `cliente`. O primeiro utilizador registado tornou-se `admin`; os seguintes ficam `cliente`.
- Admin: adicionar, editar e remover dispositivos do mapa. Cliente: consultar o mapa.
- MAC opcional; gateway detetado automaticamente quando o navegador permite (em `http:` ou `file:`; em HTTPS o navegador bloqueia sondar IPs da LAN).
- Opções por dispositivo: **Acessar** (abre `http://IP/`), **Editar** e **Apagar** (admin).
- «Varrer rede» (admin): sonda a sub-rede detetada (`1..254`) e adiciona os IPs que respondem ao mapa automaticamente; apenas verifica resposta HTTP, sem exploração.
- `ponte.html`: **interruptor de controlo entre os dois users** (`JCPereira` / `FilipePereira`) — liga/desliga a ponte de sincronização e alterna a cena ativa; **desligada por omissão** (não é total).
- Sincronização entre separadores via `BroadcastChannel` + evento `storage` quando a ponte está LIGADA.
- `ia.html`: chat com a API OpenAI (ChatGPT), também só HTML, com a chave introduzida pelo utilizador (nunca no código/git).

## Segurança / privacidade

- Sem dependências, sem servidor, sem APIs externas pagas.
- Senhas e palavra de recuperação com SHA-256 (`crypto.subtle`) no navegador.
- Dados em `localStorage` deste navegador (`mapa_rede_*`).
- Sem exploração e sem envio de dados para fora. O varrimento é manual e só deteta respostas HTTP na sub-rede local.

## Publicar / abrir

Estático: abrir `index.html` diretamente (`file:///.../MapaRedeLocal/index.html`) ou publicar a pasta na Vercel (`vercel --prod --yes`).
Em `file://` ou `http:` todas as opções funcionam: **Acessar**, **Editar**, **Apagar** e **Varrer rede**. Em HTTPS (Vercel) o navegador bloqueia o varrimento da LAN, mas o inventário e o login funcionam normalmente.

## Estrutura

```text
MapaRedeLocal/
├── index.html          # login / registo / esqueci-me da passe (autocontido)
├── app.html            # mapa (protegido, autocontido)
└── ia.html             # chat OpenAI / ChatGPT API (autocontido)
```
