# PC Comparison — AI-Powered

MVP para comparar ofertas de componentes de PC utilizando IA para extração de dados.

## Como executar

### Pré-requisitos
- Node.js 18+ (ou Docker + Docker Compose)
- Chave de API da OpenAI

### Opção 1 — Node.js direto

```bash
# 1. Configure a chave da OpenAI
cp backend/.env.example backend/.env
# Edite backend/.env e insira sua OPENAI_API_KEY

# 2. Instale as dependências do backend
cd backend && npm install

# 3. Inicie o backend
node server.js
# Rodando em http://localhost:3001

# 4. Abra o frontend
# Abra frontend/index.html no navegador OU sirva com qualquer servidor estático
```

### Opção 2 — Docker Compose

```bash
# 1. Configure a chave da OpenAI
export OPENAI_API_KEY=sua_chave_aqui

# 2. Suba os containers
docker-compose up

# Frontend: http://localhost:8080
# Backend:  http://localhost:3001
```

## Como usar

1. **Selecione o tipo de componente** (GPU, CPU, Placa-mãe, etc.)
2. **Escolha o modo:**
   - **Processar com IA**: cole a URL de uma oferta e clique em "Adicionar oferta". O backend fará o scraping e enviará o conteúdo para o GPT-4o-mini, que retornará os dados estruturados.
   - **Importar CSV**: faça upload de um arquivo `.csv` com as ofertas já processadas.
3. Repita para cada oferta que deseja comparar.
4. A tabela exibe cada oferta como uma coluna, destacando o menor preço.
5. Clique em "✕ Remover" para remover uma oferta da comparação.

## Formato do CSV

O CSV deve ter uma linha de cabeçalho com os nomes dos campos. Campos suportados:

```
store,url,name,brand,model,sku,price,original_price,installments,availability,warranty,shipping,delivery_time,image
```

Campos adicionais são agrupados automaticamente como especificações técnicas.

## Arquitetura

```
frontend/
  index.html       — Interface completa (HTML + CSS + JS vanilla)

backend/
  server.js        — API Express (scraping + IA + parse CSV)
  package.json
  Dockerfile
  .env.example

docker-compose.yml
```
