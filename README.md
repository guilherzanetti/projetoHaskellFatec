# HaskellWallet — Carteira Bitcoin Full-Stack (Haskell + React + Python)

Projeto acadêmico (Fatec) de carteira Bitcoin full-stack com backend em **Haskell (Servant + Warp)**, frontend em **React + Vite** e scripts **Python** para derivação BIP39/BIP44 e assinatura de transações.

## Funcionalidades

- Autenticação com **Argon2id** (com compatibilidade retroativa para hashes legados) e **JWT HS256** (RFC 7519).
- Autenticação em dois fatores **2FA (TOTP — RFC 6238)** com segredo Base32 e QR Code compatível com Google Authenticator / Authy.
- Criação e importação de carteiras BIP39/BIP44 com chaves privadas cifradas com **AES-256-GCM + Argon2id (`v2:`)** e migração transparente de chaves legadas.
- Carteiras **Watch-Only**, tags, agenda de contatos e notas persistidas em transações.
- Suporte a **Mainnet** e **Testnet** via `BITCOIN_NETWORK`, incluindo envios para endereços P2PKH (`1...`/`m...`/`n...`), P2SH (`3...`/`2...`) e SegWit Bech32 (`bc1q...`/`tb1q...`).
- Módulo acadêmico de **transferências P2P off-chain simuladas**, atômicas em transação de banco e separadas do saldo Bitcoin on-chain.
- Persistência plugável via **SQLite** (`LocalStore`) ou **PostgreSQL** (`DatabaseStore`).

## Variáveis de Ambiente

Copie `.env.example` para `.env` e defina um `JWT_SECRET` seguro (mínimo 32 bytes):

```bash
export JWT_SECRET="$(openssl rand -hex 32)"
export BITCOIN_NETWORK=testnet   # ou mainnet
export STORAGE_MODE=local        # ou database (requer DATABASE_URL)
export PORT=10000
```

## Como rodar localmente

### 1. Dependências Python
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
export PYTHON_BIN="$(pwd)/.venv/bin/python"
```

### 2. Backend Haskell
```bash
cabal test
cabal run meu-servant-api
```

### 3. Frontend React (modo desenvolvimento)
```bash
cd client
npm install
npm run dev
```
O proxy do Vite encaminha `/api` automaticamente para `http://localhost:10000` (personalizável via `VITE_API_TARGET`).

### 4. Testes dos scripts Python (offline)
```bash
.venv/bin/python -m unittest test/test_scripts.py
```

## Deploy no Render (Blueprint)

O arquivo `render.yaml` cria o Web Service (Docker) e um PostgreSQL gerenciado:

1. Render Dashboard → **New** → **Blueprint** → selecione este repositório.
2. Confirme os recursos `haskell-wallet` (web) e `haskell-wallet-db` (Postgres).
3. `JWT_SECRET` é gerado automaticamente; `DATABASE_URL` vem do banco.

> O PostgreSQL free do Render expira após 30 dias.

## Deploy com Docker

```bash
docker build -t haskell-wallet .
docker run -p 10000:10000 \
  -e JWT_SECRET="$(openssl rand -hex 32)" \
  -e BITCOIN_NETWORK=testnet \
  haskell-wallet
```
