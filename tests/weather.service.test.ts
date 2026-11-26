import { describe, it, expect, vi } from "vitest";
import { WeatherService } from "../src/application/services/WeatherService.js";
import { NWSApiService } from "../src/infrastructure/services/NWSApiService.js";

// Cria um NWSApiService "falso": nenhuma chamada de rede acontece.
function criarApiFake() {
  return {
    getAlerts: vi.fn(),
    getPoints: vi.fn(),
    getForecast: vi.fn(),
  };
}

function criarServico(api: ReturnType<typeof criarApiFake>) {
  return new WeatherService(api as unknown as NWSApiService);
}

describe("WeatherService.getAlertsForState", () => {
  it("retorna mensagem de falha quando a API devolve null", async () => {
    const api = criarApiFake();
    api.getAlerts.mockResolvedValue(null);

    const resultado = await criarServico(api).getAlertsForState("ca");

    expect(resultado).toBe("Failed to retrieve alerts data");
  });

  it("avisa quando não há alertas ativos (e põe o estado em maiúsculo)", async () => {
    const api = criarApiFake();
    api.getAlerts.mockResolvedValue({ features: [] });

    const resultado = await criarServico(api).getAlertsForState("ny");

    expect(api.getAlerts).toHaveBeenCalledWith("NY");
    expect(resultado).toBe("No active alerts for NY");
  });

  it("formata os alertas quando existem", async () => {
    const api = criarApiFake();
    api.getAlerts.mockResolvedValue({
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
      ],
    });

    const resultado = await criarServico(api).getAlertsForState("CA");

    expect(resultado).toContain("Active alerts for CA:");
    expect(resultado).toContain("Event: Flood Warning");
    expect(resultado).toContain("Severity: Severe");
  });

  it("usa 'Unknown' para campos ausentes", async () => {
    const api = criarApiFake();
    api.getAlerts.mockResolvedValue({ features: [{ properties: {} }] });

    const resultado = await criarServico(api).getAlertsForState("CA");

    expect(resultado).toContain("Event: Unknown");
    expect(resultado).toContain("Headline: No headline");
  });
});

describe("WeatherService.getForecastForLocation", () => {
  it("avisa que a localização pode não ser suportada quando getPoints falha", async () => {
    const api = criarApiFake();
    api.getPoints.mockResolvedValue(null);

    const resultado = await criarServico(api).getForecastForLocation(-23.5, -46.6);

    expect(resultado).toContain("Failed to retrieve grid point data");
    expect(resultado).toContain("only US locations are supported");
    expect(api.getForecast).not.toHaveBeenCalled();
  });

  it("falha quando os pontos não trazem a URL de previsão", async () => {
    const api = criarApiFake();
    api.getPoints.mockResolvedValue({ properties: {} });

    const resultado = await criarServico(api).getForecastForLocation(37.7, -122.4);

    expect(resultado).toBe("Failed to get forecast URL from grid point data");
  });

  it("falha quando getForecast devolve null", async () => {
    const api = criarApiFake();
    api.getPoints.mockResolvedValue({ properties: { forecast: "http://x/f" } });
    api.getForecast.mockResolvedValue(null);

    const resultado = await criarServico(api).getForecastForLocation(37.7, -122.4);

    expect(resultado).toBe("Failed to retrieve forecast data");
  });

  it("avisa quando não há períodos de previsão", async () => {
    const api = criarApiFake();
    api.getPoints.mockResolvedValue({ properties: { forecast: "http://x/f" } });
    api.getForecast.mockResolvedValue({ properties: { periods: [] } });

    const resultado = await criarServico(api).getForecastForLocation(37.7, -122.4);

    expect(resultado).toBe("No forecast periods available");
  });

  it("encadeia points -> forecast e formata o texto", async () => {
    const api = criarApiFake();
    api.getPoints.mockResolvedValue({ properties: { forecast: "http://x/f" } });
    api.getForecast.mockResolvedValue({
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
        ],
      },
    });

    const resultado = await criarServico(api).getForecastForLocation(37.7, -122.4);

    expect(api.getForecast).toHaveBeenCalledWith("http://x/f");
    expect(resultado).toContain("Forecast for 37.7, -122.4:");
    expect(resultado).toContain("Tonight:");
    expect(resultado).toContain("Temperature: 55°F");
    expect(resultado).toContain("Wind: 10 mph NW");
  });
});