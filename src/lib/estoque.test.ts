import { describe, expect, it } from "vitest";
import { caixasDe, paletesDe, paletesOuCaixas } from "./estoque";

describe("paletesDe", () => {
  it("divide as caixas pelo tamanho do palete", () => {
    expect(paletesDe(180, 60)).toBe(3);
  });

  it("mantem a fracao: meio palete e um numero valido de estoque", () => {
    expect(paletesDe(90, 60)).toBe(1.5);
  });

  // O ponto da funcao: produto sem palete nao vira palete nenhum, para nao
  // entrar somando caixa como se fosse palete no total do armazem.
  it("devolve null quando o produto nao e paletizado", () => {
    expect(paletesDe(180, null)).toBeNull();
    expect(paletesDe(180, undefined)).toBeNull();
    expect(paletesDe(180, 0)).toBeNull();
  });
});

describe("paletesOuCaixas", () => {
  it("converte igual a paletesDe quando ha palete", () => {
    expect(paletesOuCaixas(180, 60)).toBe(3);
  });

  it("cai para a propria quantidade quando nao ha palete", () => {
    expect(paletesOuCaixas(180, null)).toBe(180);
  });
});

describe("caixasDe", () => {
  it("multiplica os paletes pelo tamanho do palete", () => {
    expect(caixasDe(3, 60)).toBe(180);
  });

  it("devolve a quantidade intacta quando nao ha palete", () => {
    expect(caixasDe(180, null)).toBe(180);
  });

  it("volta ao valor original depois de ida e volta", () => {
    expect(caixasDe(paletesOuCaixas(180, 60), 60)).toBe(180);
  });
});
