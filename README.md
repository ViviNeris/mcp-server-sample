# Exemplo de Servidor MCP

> **Fork com testes.** Este repositório é um fork de [gabrielfroes/mcp-server-sample](https://github.com/gabrielfroes/mcp-server-sample), criado por Gabriel Froes para o canal Código Fonte TV. O servidor MCP é do autor original. O que foi adicionado neste fork é a suíte de testes descrita na seção [Testes](#testes).

Criado para fins educacionais no canal Código Fonte TV, este projeto demonstra como construir um servidor MCP com integração a APIs externas e validação de dados.

Este repositório contém um exemplo de implementação de um servidor MCP (_Model Context Protocol_) em Node.js/TypeScript, que fornece duas ferramentas para obter informações meteorológicas usando a API do National Weather Service (NWS) dos EUA.

## Funcionalidades

- **get-alerts**: Retorna alertas meteorológicos ativos para um estado (código de duas letras, ex: `CA`, `NY`).
- **get-forecast**: Retorna a previsão do tempo para coordenadas geográficas (latitude, longitude).
- Validação de entrada usando [Zod](https://github.com/colinhacks/zod).
- Integração com a API do NWS usando `fetch` (camada de infraestrutura).
- Comunicação via _stdio_ usando o protocolo MCP (`@modelcontextprotocol/sdk`).

## Arquitetura

O projeto segue uma arquitetura em camadas inspirada em padrões de **Domain-Driven Design** (DDD):

- **Domain** (`src/domain`):
  Definição de interfaces e tipos que representam as estruturas de dados (ex: `AlertFeature`, `ForecastPeriod`, `AlertsResponse`).

- **Infrastructure** (`src/infrastructure`):
  Implementação de serviços externos, como o `NWSApiService`, responsável por realizar as chamadas HTTP à API do NWS.

- **Application** (`src/application`):
  Contém a lógica de negócio no `WeatherService`, que processa e formata os dados vindos da infraestrutura.

- **Interface** (`src/interface`):
  Inclui controladores (`WeatherToolsController`) que registram as ferramentas no servidor MCP, definem schemas de validação e retornam os resultados.

- **Entry Point** (`src/main.ts`):
  Inicializa o `McpServer`, configura o transporte (`StdioServerTransport`), instancia serviços e controladores, e inicia escuta em _stdio_.

A estrutura de pastas é a seguinte:

```
src/
├── domain/
│   └── models/           # Interfaces de domínio
├── infrastructure/
│   └── services/         # Implementações da API externa (NWS)
├── application/
│   └── services/         # Lógica de negócio e formatação de dados
├── interface/
│   └── controllers/      # Registro das ferramentas MCP e validação
└── main.ts               # Ponto de entrada do servidor
build/                     # Código JavaScript compilado
```

## Instalação

```bash
git clone <REPOSITÓRIO_URL>
cd mcp-server-sample
npm install
npm run build
```

## Uso

Após o build, você pode executar o servidor diretamente:

```bash
node build/main.js
```

Ou, se registrado como binário (`weather`):

```bash
npm link
weather
```

O servidor iniciará na saída padrão (_stdio_) e aguardará requisições MCP.

## Testes

Este fork adiciona testes em quatro níveis, usando [Vitest](https://vitest.dev/):

| Nível | O que valida | Arquivo |
|---|---|---|
| Unitário | A lógica do `WeatherService`, com a API do clima simulada (mock) | `tests/weather.service.test.ts` |
| Integração | O servidor MCP real conversando com um client em memória (`InMemoryTransport`): tools registradas, descrições, schemas, validação de entrada e respostas | `tests/mcp.integration.test.ts` |
| E2E | O servidor compilado (`build/main.js`) rodando como processo separado, via stdio | `tests/mcp.e2e.test.ts` |
| Eval | Se um modelo de linguagem (Azure OpenAI) escolhe a tool e os parâmetros certos | `tests/mcp.eval.test.ts` |

### Rodando os testes

```
npm install
npm test
```

O `npm test` roda os testes unitários, de integração e E2E, sem chamar a API real do clima e sem chamar o modelo. O teste E2E compila o projeto sozinho.

Para rodar o teste E2E com a API real do clima (precisa de internet):

```
REAL_API=1 npx vitest run tests/mcp.e2e.test.ts
```

### Eval (chama um modelo de verdade)

O eval envia perguntas a um modelo junto com a lista de tools do MCP e confere se ele escolhe a tool e os parâmetros esperados, repetindo cada pergunta 3 vezes. Ele **tem custo** (pequeno) e fica desligado por padrão.

1. Crie um arquivo `.env` na raiz, com base no `.env.example`:

```
AZURE_OPENAI_ENDPOINT=https://seu-recurso.openai.azure.com
AZURE_OPENAI_API_KEY=sua-chave-aqui
AZURE_OPENAI_API_VERSION=versao-da-api
AZURE_OPENAI_CHAT_DEPLOYMENT=nome-do-deployment
```

2. Rode:

```
RUN_EVALS=1 npx vitest run tests/mcp.eval.test.ts
```

Se a sua rede usa um certificado próprio (proxy corporativo) e der erro de certificado, adicione `NODE_OPTIONS=--use-system-ca` antes do comando.

> O arquivo `.env` está no `.gitignore`. Nunca publique suas chaves.

## Contribuição

Pull requests são bem-vindos! Sinta-se à vontade para abrir issues e discutir melhorias.

## Código Fonte TV

Para mais detalhes sobre a implementação, assista ao vídeo no canal [Código Fonte TV](https://youtu.be/NUOzYPSNaNk).