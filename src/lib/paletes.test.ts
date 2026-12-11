import { describe, expect, it } from "vitest";
import {
  descreverDivergencia,
  paleteDiverge,
  resumirNotasPalete,
  sugerirNfPalete,
  type NotaPaleteBruta,
} from "./paletes";

describe("resumirNotasPalete", () => {
  const notas: NotaPaleteBruta[] = [
    {
      id: "a",
      numero: "391820",
      quantidade_inicial: "16",
      fisico_quantidade: "22",
      fisico_tipo: "PBR",
      created_at: "2026-12-08T10:00:00Z",
      ofs: { numero: "6100277094" },
      nota_baixas: [
        { id: "b2", quantidade: "6", of_saida: "6100280002", created_at: "2026-12-10T10:00:00Z" },
        { id: "b1", quantidade: "4", of_saida: "6100280001", created_at: "2026-12-09T10:00:00Z" },
      ],
    },
    {
      id: "c",
      numero: "391570",
      quantidade_inicial: 24,
      fisico_quantidade: 24,
      fisico_tipo: "CHEP",
      created_at: "2026-12-07T10:00:00Z",
      ofs: { numero: "6100278900" },
      nota_baixas: [{ id: "b3", quantidade: 24, of_saida: "6100280003", created_at: "2026-12-08T10:00:00Z" }],
    },
  ];

  it("calcula o que saiu e o que falta de cada NF", () => {
    const { linhas } = resumirNotasPalete(notas);
    expect(linhas[0]).toMatchObject({ chepNota: 16, chepSaiu: 10, emAberto: 6, ofEntrada: "6100277094" });
    expect(linhas[1]).toMatchObject({ chepNota: 24, chepSaiu: 24, emAberto: 0 });
  });

  it("ordena as saidas da mais antiga para a mais nova", () => {
    const { linhas } = resumirNotasPalete(notas);
    expect(linhas[0].saidas.map((s) => s.ofSaida)).toEqual(["6100280001", "6100280002"]);
  });

  it("marca a divergencia so onde a nota nao bate", () => {
    const { linhas } = resumirNotasPalete(notas);
    expect(linhas[0].divergencia).toBe("NF 16 CHEP · chegou 22 PBR");
    expect(linhas[1].divergencia).toBeNull();
  });

  it("soma os totais do painel", () => {
    expect(resumirNotasPalete(notas)).toMatchObject({
      chepEmAberto: 6,
      chepSaiu: 34,
      notasAbertas: 1,
      notasDivergentes: 1,
    });
  });

  it("separa o historico a conferir do CHEP confirmado e traz as pistas", () => {
    const r = resumirNotasPalete(
      [
        { ...notas[0], of_id: "of1", conferir: true },
        { ...notas[1], of_id: "of2", conferir: false, nota_baixas: [] },
      ],
      new Map([["of1", ["6100290001", "6100290002"]]])
    );
    expect(r).toMatchObject({
      chepEmAberto: 24,
      notasAbertas: 1,
      notasAConferir: 1,
      chepAConferir: 6,
    });
    expect(r.linhas[0].pistas).toEqual(["6100290001", "6100290002"]);
    expect(r.linhas[1].pistas).toEqual([]);
  });

  it("aguenta nota sem saidas e sem fisico", () => {
    const r = resumirNotasPalete([
      { id: "x", numero: "1", quantidade_inicial: 5, fisico_quantidade: null, fisico_tipo: null, created_at: "2026-12-01T00:00:00Z" },
    ]);
    expect(r.linhas[0]).toMatchObject({ chepSaiu: 0, emAberto: 5, divergencia: null, saidas: [] });
  });
});

describe("paleteDiverge", () => {
  it("acusa o caso real: NF diz 16 CHEP, chegam 22 PBR", () => {
    expect(paleteDiverge({ chepNota: 16, fisicoQuantidade: 22, fisicoTipo: "PBR" })).toBe(true);
  });

  it("acusa tipo trocado mesmo com a quantidade igual", () => {
    expect(paleteDiverge({ chepNota: 24, fisicoQuantidade: 24, fisicoTipo: "PBR" })).toBe(true);
  });

  it("acusa quantidade diferente mesmo sendo CHEP", () => {
    expect(paleteDiverge({ chepNota: 24, fisicoQuantidade: 20, fisicoTipo: "CHEP" })).toBe(true);
  });

  it("nao acusa quando a nota bate com o fisico", () => {
    expect(paleteDiverge({ chepNota: 24, fisicoQuantidade: 24, fisicoTipo: "CHEP" })).toBe(false);
  });

  it("nao acusa sem fisico anotado", () => {
    expect(paleteDiverge({ chepNota: 16, fisicoQuantidade: null, fisicoTipo: null })).toBe(false);
    expect(paleteDiverge({ chepNota: 16, fisicoQuantidade: 22, fisicoTipo: null })).toBe(false);
  });
});

describe("descreverDivergencia", () => {
  it("descreve nota x fisico", () => {
    expect(descreverDivergencia({ chepNota: 16, fisicoQuantidade: 22, fisicoTipo: "PBR" })).toBe(
      "NF 16 CHEP · chegou 22 PBR"
    );
  });

  it("e nulo quando bate", () => {
    expect(descreverDivergencia({ chepNota: 24, fisicoQuantidade: 24, fisicoTipo: "CHEP" })).toBeNull();
  });
});

describe("sugerirNfPalete", () => {
  it("sugere a NF seguinte a de produto", () => {
    expect(sugerirNfPalete("391819")).toBe("391820");
  });

  it("nao sugere para NF vazia ou com letras", () => {
    expect(sugerirNfPalete("")).toBeNull();
    expect(sugerirNfPalete(null)).toBeNull();
    expect(sugerirNfPalete("NF-12")).toBeNull();
  });
});
