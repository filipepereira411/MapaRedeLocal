# MapaRedeLocal

App de **inventário / mapeamento de rede local** (manual e seguro), com autenticação.

## Funcionalidades

- **Login / logout / registo / esqueci-me da passe** (reposição com palavra de recuperação definida no registo).
- **Perfis**: `admin` e `cliente`. O primeiro utilizador registado torna-se **admin**; os seguintes ficam **cliente**.
- **Admin**: adicionar, editar e apagar dispositivos do mapa.
- **Cliente**: consultar o mapa e as interfaces locais.
- **Rede**: mostra apenas as **interfaces locais** do próprio servidor (`os.networkInterfaces()`); **não faz scan/probe** a outros IPs.

## Segurança / privacidade

- Sem dependências. Passwords e palavra de recuperação com `scrypt` (Node.js).
- Sessões em memória (reiniciar o servidor termina sessões).
- Dados locais em `data/*.json` (ignorado no git). **Não apagar em produção sem backup.**
- Sem scanning de rede, sem exploração, sem envio de dados para fora.

## Arrancar

```powershell
cd "C:\Users\JCPereira\Desktop\Filipe Pereira\MapaRedeLocal"
node server.js
```

Abrir <http://localhost:3000>. Outra porta: `$env:PORT=8080; node server.js`.
Rede local: `$env:HOST="0.0.0.0"; node server.js` (o servidor mostra os IPs locais).

## Vercel / modo estático

Funciona no Vercel (e em qualquer alojamento estático) **sem precisar do `server.js`**: o `js/app.js` usa `localStorage` do browser para autenticação e inventário.

Opcionalmente, `node server.js` dá API real + persistência em `data/*.json` e mostra as interfaces locais reais do PC. Se o server.js estiver a correr, a app usa a API automaticamente; se não, entra em modo estático.

## Estrutura

```text
MapaRedeLocal/
├── index.html          # login / registo / esqueci-me da passe
├── app.html            # mapa (protegido)
├── css/estilo.css
├── js/app.js
├── server.js           # API + estático, sem dependências
├── vercel.json
├── package.json
└── data/               # criado em runtime (ignorado)
```
