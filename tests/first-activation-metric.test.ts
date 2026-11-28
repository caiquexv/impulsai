import { describe, expect, it } from "vitest";
import { firstActivationSeconds, toIndicatorsResult } from "@/lib/campaign-ui/indicators-adapter";
import { formatDuration } from "@/lib/campaign-ui/labels";

const base = {
  campaignsActivated: 1, firstActivatedAt: "2026-11-27T12:00:00Z", disclosureConfirmedAt: null,
  byOrigin: [{ origin: "LIVE_DEMO", views: 0, comerForaInterest: 0, returnIntent: 0, interestRate: null, returnRate: null }],
};
const seconds = (payload: Record<string, unknown>) => {
  const result = toIndicatorsResult({ ...base, ...payload });
  if (result.state !== "ready") throw new Error("indicadores indisponíveis");
  return result.data.secondsToFirstActivation;
};

describe("tempo até a primeira ativação", () => {
  it("valores válidos do servidor são preservados, inclusive zero legítimo", () => {
    expect(seconds({ secondsToFirstActivation: 5_400 })).toBe(5_400);
    expect(seconds({ secondsToFirstActivation: 0 })).toBe(0);
    expect(formatDuration(0)).toBe("0 min");
    expect(formatDuration(5_400)).toBe("1 h 30 min");
  });

  it("ausência de valor ou de primeira ativação é indisponível, nunca zero", () => {
    expect(seconds({ secondsToFirstActivation: null })).toBeNull();
    expect(seconds({ secondsToFirstActivation: undefined })).toBeNull();
    expect(seconds({ firstActivatedAt: null, campaignsActivated: 0, secondsToFirstActivation: 0 })).toBeNull();
    expect(firstActivationSeconds(120, null)).toBeNull();
    expect(formatDuration(null)).toBe("Indisponível");
  });

  it("valores inválidos tornam só esta métrica indisponível, sem derrubar os demais indicadores", () => {
    for (const invalid of [-1, Number.NaN, Number.POSITIVE_INFINITY, "300", {}, true]) {
      const result = toIndicatorsResult({ ...base, secondsToFirstActivation: invalid });
      expect(result.state).toBe("ready");
      if (result.state === "ready") {
        expect(result.data.secondsToFirstActivation).toBeNull();
        expect(result.data.campaignsActivated).toBe(1);
      }
    }
    expect(formatDuration(-60)).toBe("Indisponível");
    expect(formatDuration(Number.NaN)).toBe("Indisponível");
  });

  it("intervalos menores que um minuto não aparecem como zero", () => {
    expect(formatDuration(20)).toBe("menos de 1 min");
    expect(formatDuration(59)).toBe("menos de 1 min");
    expect(formatDuration(60)).toBe("1 min");
  });
});
