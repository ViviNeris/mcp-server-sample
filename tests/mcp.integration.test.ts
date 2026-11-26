import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { WeatherService } from "../src/application/services/WeatherService.js";
import { NWSApiService } from "../src/infrastructure/services/NWSApiService.js";
import { WeatherToolsController } from "../src/interface/controllers/WeatherToolsController.js";

// Sobe o servidor MCP de verdade, mas conversa com ele em memória
// (sem Claude Desktop, sem stdio, sem rede).
const apiFake = {
  getAlerts: vi.fn(),
  getPoints: vi.fn(),
  getForecast: vi.fn(),
};

let client: Client;

beforeAll(async () => {
  const server = new McpServer({ name: "weather-test", version: "1.0.0" });
  const service = new WeatherService(apiFake as unknown as NWSApiService);
  new WeatherToolsController(server, service);

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "test-client", version: "1.0.0" });

  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
});

afterAll(async () => {
  await client.close();
});

describe("servidor MCP (via client em memória)", () => {
  it("lista as duas tools esperadas", async () => {
    const { tools } = await client.listTools();

    expect(tools.map((t) => t.name).sort()).toEqual(["get-alerts", "get-forecast"]);
  });

  it("get-alerts devolve o texto do serviço", async () => {
    apiFake.getAlerts.mockResolvedValue({ features: [] });

    const result = await client.callTool({
      name: "get-alerts",
      arguments: { state: "CA" },
    });

    expect(result.content).toEqual([
      { type: "text", text: "No active alerts for CA" },
    ]);
  });

  it("rejeita estado com tamanho inválido (schema Zod)", async () => {
    // Dependendo da versão do SDK, vem como erro lançado ou como isError.
    const resultado = await client
      .callTool({ name: "get-alerts", arguments: { state: "CALIFORNIA" } })
      .catch((e) => ({ isError: true, erro: e }));

    expect(resultado.isError).toBe(true);
  });

  it("rejeita latitude fora do intervalo", async () => {
    const resultado = await client
      .callTool({
        name: "get-forecast",
        arguments: { latitude: 999, longitude: 0 },
      })
      .catch((e) => ({ isError: true, erro: e }));

    expect(resultado.isError).toBe(true);
  });
});