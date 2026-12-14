import { describe, expect, it } from "vitest";
import { paleteQuebrado } from "./saida";

describe("paleteQuebrado", () => {
  it("palete fechado nao avisa", () => {
    expect(paleteQuebrado(1870, 85, 3740)).toBeNull();
    expect(paleteQuebrado(180, 180, 3960)).toBeNull();
  });

  it("22 digitado por costume sugere 22 paletes em caixas", () => {
    expect(paleteQuebrado(22, 85, 1870)).toEqual({ seForPalete: 1870 });
    expect(paleteQuebrado(16, 180, 3960)).toEqual({ seForPalete: 2880 });
  });

  it("nao sugere o que passa do saldo da nota, mas ainda avisa", () => {
    expect(paleteQuebrado(22, 85, 1785)).toEqual({ seForPalete: null });
    expect(paleteQuebrado(100, 85, 1870)).toEqual({ seForPalete: null });
  });

  it("levar toda a sobra da nota e permitido sem aviso", () => {
    expect(paleteQuebrado(40, 85, 40)).toBeNull();
  });

  it("produto sem palete, vazio ou zero nao avisa", () => {
    expect(paleteQuebrado(22, null, 100)).toBeNull();
    expect(paleteQuebrado(0, 85, 100)).toBeNull();
    expect(paleteQuebrado(NaN, 85, 100)).toBeNull();
  });
});
