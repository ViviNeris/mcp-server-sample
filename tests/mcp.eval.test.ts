import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { WeatherService } from "../src/application/services/WeatherService.js";
import { NWSApiService } from "../src/infrastructure/services/NWSApiService.js";
import { WeatherToolsController } from "../src/interface/controllers/WeatherToolsController.js";

// ---------------------------------------------------------------------------
// EVAL: o modelo escolhe a tool certa, com os parâmetros certos?
//
// Fluxo de cada caso:
//   pergunta + lista de tools do MCP  ->  modelo (Azure OpenAI)  ->  tool escolhida
//   e depois comparamos a escolha com o que esperamos.
// As tools NÃO são executadas: só olhamos a decisão do modelo.
//
// Este teste CHAMA UM MODELO DE VERDADE (tem custo, pequeno). Por isso fica
// desligado por padrão. Para rodar:
//   RUN_EVALS=1 npx vitest run tests/mcp.eval.test.ts
// ---------------------------------------------------------------------------

try {
  process.loadEnvFile(".env"); // carrega o .env (Node 20.12+); ignora se não existir
} catch {}

const {
  AZURE_OPENAI_ENDPOINT,
  AZURE_OPENAI_API_KEY,
  AZURE_OPENAI_API_VERSION,
  AZURE_OPENAI_CHAT_DEPLOYMENT,
  RUN_EVALS,
} = process.env;

const configurado =
  !!RUN_EVALS &&
  !!AZURE_OPENAI_ENDPOINT &&
  !!AZURE_OPENAI_API_KEY &&
  !!AZURE_OPENAI_API_VERSION &&
  !!AZURE_OPENAI_CHAT_DEPLOYMENT;

const REPETICOES = 3; // o modelo pode variar: repetimos cada pergunta
const MINIMO_ACERTOS = 2; // e exigimos pelo menos 2 de 3

type Caso = {
  nome: string;
  pergunta: string;
  tool: "get-alerts" | "get-forecast" | null; // null = não deve chamar tool
  confere?: (args: any) => boolean; // confere os parâmetros escolhidos
};

const perto = (a: number, b: number, tolerancia: number) =>
  typeof a === "number" && Math.abs(a - b) <= tolerancia;

const CASOS: Caso[] = [
  {
    nome: "alertas da Califórnia",
    pergunta: "Tem algum alerta de tempo severo na Califórnia agora?",
    tool: "get-alerts",
    confere: (a) => String(a.state).toUpperCase() === "CA",
  },
  {
    nome: "alertas do Texas (em inglês)",
    pergunta: "Are there any active weather alerts in Texas?",
    tool: "get-alerts",
    confere: (a) => String(a.state).toUpperCase() === "TX",
  },
  {
    nome: "previsão com coordenadas explícitas",
    pergunta: "Qual a previsão do tempo para latitude 37.77 e longitude -122.42?",
    tool: "get-forecast",
    confere: (a) => perto(a.latitude, 37.77, 0.1) && perto(a.longitude, -122.42, 0.1),
  },
  {
    nome: "previsão de uma cidade (modelo infere as coordenadas)",
    pergunta: "Como vai estar o tempo em Miami nos próximos dias?",
    tool: "get-forecast",
    confere: (a) => perto(a.latitude, 25.76, 1) && perto(a.longitude, -80.19, 1),
  },
  {
    nome: "pergunta fora do escopo (não deve usar tool)",
    pergunta: "Qual é a capital da França?",
    tool: null,
  },
];

// --- Chamada ao Azure OpenAI (Chat Completions com tools) ------------------
async function perguntarAoModelo(pergunta: string, tools: any[]) {
  const base = AZURE_OPENAI_ENDPOINT!.replace(/\/+$/, "");
  const url =
    `${base}/openai/deployments/${AZURE_OPENAI_CHAT_DEPLOYMENT}` +
    `/chat/completions?api-version=${AZURE_OPENAI_API_VERSION}`;

  const resposta = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "api-key": AZURE_OPENAI_API_KEY! },
    body: JSON.stringify({
      messages: [
        { role: "system", content: "Você é um assistente. Use as ferramentas quando forem necessárias." },
        { role: "user", content: pergunta },
      ],
      tools: tools.map((t) => ({
        type: "function",
        function: { name: t.name, description: t.description, parameters: t.inputSchema },
      })),
      tool_choice: "auto",
    }),
  });

  if (!resposta.ok) {
    throw new Error(`Azure OpenAI respondeu ${resposta.status}: ${await resposta.text()}`);
  }

  const dados: any = await resposta.json();
  const chamadas = dados.choices?.[0]?.message?.tool_calls ?? [];
  if (chamadas.length === 0) return null;

  return {
    nome: chamadas[0].function.name as string,
    args: JSON.parse(chamadas[0].function.arguments || "{}"),
  };
}

// --- Servidor MCP em memória, só para ler a lista de tools -----------------
let client: Client;
let tools: any[];

beforeAll(async () => {
  const server = new McpServer({ name: "weather-eval", version: "1.0.0" });
  new WeatherToolsController(server, new WeatherService({} as unknown as NWSApiService));

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "eval-client", version: "1.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  tools = (await client.listTools()).tools;
});

afterAll(async () => {
  await client?.close();
});

describe.skipIf(!configurado)("EVAL: o modelo usa as tools do MCP corretamente", () => {
  it.each(CASOS)(
    "$nome",
    async (caso) => {
      let acertos = 0;
      const detalhes: string[] = [];

      for (let i = 1; i <= REPETICOES; i++) {
        const escolha = await perguntarAoModelo(caso.pergunta, tools);

        const ok =
          caso.tool === null
            ? escolha === null
            : escolha?.nome === caso.tool && (caso.confere ? caso.confere(escolha.args) : true);

        if (ok) acertos++;
        detalhes.push(
          `  #${i} ${ok ? "OK  " : "FALHA"} -> ${escolha ? `${escolha.nome} ${JSON.stringify(escolha.args)}` : "(sem tool)"}`
        );
      }

      console.log(`\n${caso.nome}  [${acertos}/${REPETICOES}]\n${detalhes.join("\n")}`);
      expect(acertos).toBeGreaterThanOrEqual(MINIMO_ACERTOS);
    },
    60_000
  );
});