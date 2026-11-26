import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from "vitest";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { WeatherService } from "../src/application/services/WeatherService.js";
import { NWSApiService } from "../src/infrastructure/services/NWSApiService.js";
import { WeatherToolsController } from "../src/interface/controllers/WeatherToolsController.js";

// Servidor MCP real conversando com um client em memória
// (sem Claude Desktop, sem stdio, sem rede).
// Só a API do clima é falsa.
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

// Limpa os mocks antes de cada teste, para um não influenciar o outro.
beforeEach(() => {
  Object.values(apiFake).forEach((mock) => mock.mockReset());
});

afterAll(async () => {
  await client.close();
});

// Helper: pega o texto da primeira parte da resposta de uma tool.
function textoDaResposta(result: any): string {
  return result.content[0].text;
}

describe("catálogo de tools (listTools)", () => {
  it("lista as duas tools esperadas", async () => {
    const { tools } = await client.listTools();

    expect(tools.map((t) => t.name).sort()).toEqual(["get-alerts", "get-forecast"]);
  });

  // Item 4: o modelo decide quando usar a tool lendo a descrição e o schema.
  // Se isso mudar sem querer, este teste deve quebrar.
  it("expõe descrição e schema corretos para get-alerts", async () => {
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === "get-alerts")!;

    expect(tool.description).toBe("Get weather alerts for a state");
    expect(tool.inputSchema.required).toEqual(["state"]);
    expect(tool.inputSchema.properties).toMatchObject({
      state: {
        type: "string",
        minLength: 2,
        maxLength: 2,
        description: "Two-letter state code (e.g. CA, NY)",
      },
    });
  });

  it("expõe descrição e schema corretos para get-forecast", async () => {
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === "get-forecast")!;

    expect(tool.description).toBe("Get weather forecast for a location");
    expect(tool.inputSchema.required).toEqual(["latitude", "longitude"]);
    expect(tool.inputSchema.properties).toMatchObject({
      latitude: { type: "number", minimum: -90, maximum: 90 },
      longitude: { type: "number", minimum: -180, maximum: 180 },
    });
  });
});

describe("tool get-alerts", () => {
  it("devolve mensagem quando não há alertas", async () => {
    apiFake.getAlerts.mockResolvedValue({ features: [] });

    const result = await client.callTool({
      name: "get-alerts",
      arguments: { state: "CA" },
    });

    expect(result.content).toEqual([
      { type: "text", text: "No active alerts for CA" },
    ]);
  });

  // Item 2: alertas de verdade passando pelo MCP inteiro.
  it("devolve os alertas formatados quando existem", async () => {
    apiFake.getAlerts.mockResolvedValue({
      features: [
        {
          properties: {
            event: "Flood Warning",
            areaDesc: "Los Angeles",
            severity: "Severe",
            status: "Actual",
            headline: "Flood warning issued",
          },
        },
        {
          properties: {
            event: "Heat Advisory",
            areaDesc: "San Diego",
            severity: "Moderate",
            status: "Actual",
            headline: "Heat advisory issued",
          },
        },
      ],
    });

    const result = await client.callTool({
      name: "get-alerts",
      arguments: { state: "ca" }, // minúsculo de propósito
    });

    const texto = textoDaResposta(result);
    expect(apiFake.getAlerts).toHaveBeenCalledWith("CA"); // virou maiúsculo
    expect(texto).toContain("Active alerts for CA:");
    expect(texto).toContain("Event: Flood Warning");
    expect(texto).toContain("Area: Los Angeles");
    expect(texto).toContain("Event: Heat Advisory");
    expect(result.isError).toBeFalsy();
  });

  // Item 3: API fora do ar (devolve null).
  // Hoje o código trata isso como TEXTO normal, não como erro do MCP.
  it("devolve mensagem de falha em texto quando a API falha", async () => {
    apiFake.getAlerts.mockResolvedValue(null);

    const result = await client.callTool({
      name: "get-alerts",
      arguments: { state: "CA" },
    });

    expect(textoDaResposta(result)).toBe("Failed to retrieve alerts data");
    expect(result.isError).toBeFalsy();
  });
});

describe("tool get-forecast", () => {
  // Item 1: caminho feliz, com as duas chamadas encadeadas.
  it("devolve a previsão formatada quando a API responde", async () => {
    apiFake.getPoints.mockResolvedValue({
      properties: { forecast: "https://api.weather.gov/gridpoints/MTR/85,105/forecast" },
    });
    apiFake.getForecast.mockResolvedValue({
      properties: {
        periods: [
          {
            name: "Tonight",
            temperature: 55,
            temperatureUnit: "F",
            windSpeed: "10 mph",
            windDirection: "NW",
            shortForecast: "Clear",
          },
          {
            name: "Tomorrow",
            temperature: 68,
            temperatureUnit: "F",
            windSpeed: "5 mph",
            windDirection: "W",
            shortForecast: "Sunny",
          },
        ],
      },
    });

    const result = await client.callTool({
      name: "get-forecast",
      arguments: { latitude: 37.77, longitude: -122.42 },
    });

    const texto = textoDaResposta(result);
    expect(apiFake.getPoints).toHaveBeenCalledWith(37.77, -122.42);
    expect(apiFake.getForecast).toHaveBeenCalledWith(
      "https://api.weather.gov/gridpoints/MTR/85,105/forecast"
    );
    expect(texto).toContain("Forecast for 37.77, -122.42:");
    expect(texto).toContain("Tonight:");
    expect(texto).toContain("Temperature: 55°F");
    expect(texto).toContain("Tomorrow:");
    expect(texto).toContain("Temperature: 68°F");
    expect(result.isError).toBeFalsy();
  });

  // Item 3: falha na primeira chamada (local fora dos EUA, por exemplo).
  it("avisa que só há suporte a locais dos EUA quando getPoints falha", async () => {
    apiFake.getPoints.mockResolvedValue(null);

    const result = await client.callTool({
      name: "get-forecast",
      arguments: { latitude: -23.55, longitude: -46.63 }, // São Paulo
    });

    const texto = textoDaResposta(result);
    expect(texto).toContain("Failed to retrieve grid point data");
    expect(texto).toContain("only US locations are supported");
    expect(apiFake.getForecast).not.toHaveBeenCalled();
    expect(result.isError).toBeFalsy();
  });

  // Item 3: falha na segunda chamada.
  it("devolve mensagem de falha quando getForecast falha", async () => {
    apiFake.getPoints.mockResolvedValue({
      properties: { forecast: "https://api.weather.gov/x" },
    });
    apiFake.getForecast.mockResolvedValue(null);

    const result = await client.callTool({
      name: "get-forecast",
      arguments: { latitude: 37.77, longitude: -122.42 },
    });

    expect(textoDaResposta(result)).toBe("Failed to retrieve forecast data");
  });
});

describe("validação de entrada (schema Zod)", () => {
  // Dependendo da versão do SDK, o erro vem lançado ou como isError.
  async function chamarEEsperarErro(name: string, args: Record<string, unknown>) {
    const resultado: any = await client
      .callTool({ name, arguments: args })
      .catch((e) => ({ isError: true, erro: e }));
    expect(resultado.isError).toBe(true);
  }

  it("rejeita estado com tamanho inválido", async () => {
    await chamarEEsperarErro("get-alerts", { state: "CALIFORNIA" });
  });

  it("rejeita latitude fora do intervalo", async () => {
    await chamarEEsperarErro("get-forecast", { latitude: 999, longitude: 0 });
  });
});