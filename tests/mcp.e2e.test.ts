import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execSync } from "node:child_process";
import { resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

// E2E: roda o servidor COMPILADO (build/main.js) como um processo de verdade
// e conversa com ele por stdio, o mesmo canal que o Claude Desktop usaria.
// Nada de mock: o main.ts, o build e o transporte real entram no teste.

const RAIZ = process.cwd();
const SERVIDOR = resolve(RAIZ, "build/main.js");

let client: Client;

beforeAll(async () => {
  // 1. Compila o projeto (equivale a "npm run build").
  execSync("npx tsc", { cwd: RAIZ, stdio: "pipe" });

  // 2. Inicia o servidor como processo filho e conecta por stdio.
  const transport = new StdioClientTransport({
    command: "node",
    args: [SERVIDOR],
  });
  client = new Client({ name: "e2e-client", version: "1.0.0" });
  await client.connect(transport);
}, 60_000);

afterAll(async () => {
  await client?.close(); // também encerra o processo filho
});

describe("E2E: servidor real via stdio", () => {
  it("inicia, responde ao handshake e identifica o servidor", async () => {
    const info = client.getServerVersion();

    expect(info?.name).toBe("weather");
    expect(info?.version).toBe("1.0.0");
  });

  it("lista as duas tools do servidor compilado", async () => {
    const { tools } = await client.listTools();

    expect(tools.map((t) => t.name).sort()).toEqual(["get-alerts", "get-forecast"]);
  });

  it("rejeita entrada inválida (a validação funciona no servidor real)", async () => {
    const resultado: any = await client
      .callTool({ name: "get-alerts", arguments: { state: "CALIFORNIA" } })
      .catch((e) => ({ isError: true, erro: e }));

    expect(resultado.isError).toBe(true);
  });

  // Este teste usa a API REAL do clima (internet). Fica desligado por padrão
  // porque pode falhar por causa da rede ou do serviço externo.
  // Para rodar: REAL_API=1 npx vitest run tests/mcp.e2e.test.ts
  it.skipIf(!process.env.REAL_API)(
    "get-alerts responde com texto usando a API real",
    async () => {
      const resultado: any = await client.callTool({
        name: "get-alerts",
        arguments: { state: "CA" },
      });

      const texto: string = resultado.content[0].text;
      expect(resultado.isError).toBeFalsy();
      expect(texto).toMatch(/^(Active alerts for CA|No active alerts for CA)/);
    },
    30_000
  );
});