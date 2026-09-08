import { describe, expect, it } from "vitest";
import { EstoqueAtualRow } from "@/types";
import { gerarMensagem, montarCSV } from "./exportar";

const HOJE = new Date("2026-09-08T12:00:00");

function row(p: Partial<EstoqueAtualRow> = {}): EstoqueAtualRow {
  return {
    id: "1",
    nome: "CREME DE LEITE",
    unidade: "cx",
    categoria: "LEITE",
    estoque_atual: 600,
    caixas_por_palete: 60,
    estoque_minimo: 100,
    custo_medio: 27.6,
    valor_estoque: 16560,
    ...p,
  } as EstoqueAtualRow;
}

describe("gerarMensagem", () => {
  it("mostra a quantidade em caixas e o equivalente em paletes", () => {
    expect(gerarMensagem([row()], 16560, 10, HOJE)).toContain("CREME DE LEITE: 600 cx (10 pal.)");
  });

  it("omite os paletes quando o produto nao e paletizado", () => {
    const texto = gerarMensagem([row({ caixas_por_palete: null })], 0, 0, HOJE);
    expect(texto).toContain("CREME DE LEITE: 600 cx");
    expect(texto).not.toContain("pal.");
  });

  it("marca com aviso o produto no minimo ou abaixo dele", () => {
    expect(gerarMensagem([row({ estoque_atual: 100 })], 0, 0, HOJE)).toContain("⚠️");
    expect(gerarMensagem([row({ estoque_atual: 101 })], 0, 0, HOJE)).not.toContain("⚠️");
  });
});

describe("montarCSV", () => {
  it("usa ponto e virgula e virgula decimal, o que o Excel pt-BR entende", () => {
    const linhas = montarCSV([row()]).split("\n");
    expect(linhas[1]).toBe(
      '"CREME DE LEITE";"LEITE";"cx";"600";"10";"100";"27,60";"16560,00";"Ok"'
    );
  });

  it("escapa aspas do nome em vez de quebrar a coluna", () => {
    const linhas = montarCSV([row({ nome: 'LEITE "ESPECIAL"' })]).split("\n");
    expect(linhas[1]).toContain('"LEITE ""ESPECIAL"""');
  });

  it("deixa a coluna de paletes vazia quando nao ha palete", () => {
    const linhas = montarCSV([row({ caixas_por_palete: null })]).split("\n");
    expect(linhas[1]).toContain(';"";');
  });
});
