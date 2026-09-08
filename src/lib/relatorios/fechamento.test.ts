import { describe, expect, it } from "vitest";
import { EstoqueAtualRow, Movimentacao } from "@/types";
import { gerarFechamento } from "./fechamento";

const HOJE = new Date("2026-09-08T12:00:00");

function mov(p: Partial<Movimentacao> & { quantidade: number }): Movimentacao {
  return {
    id: crypto.randomUUID(),
    produto_id: "p1",
    tipo: "saida",
    observacao: null,
    nota_fiscal: null,
    transportadora: null,
    created_at: HOJE.toISOString(),
    produtos: { caixas_por_palete: 60, nome: "CREME DE LEITE" } as Movimentacao["produtos"],
    ...p,
  } as Movimentacao;
}

function linha(nome: string, texto: string): EstoqueAtualRow {
  void texto;
  return {
    id: nome,
    nome,
    estoque_atual: 600,
    caixas_por_palete: 60,
    estoque_minimo: 0,
  } as EstoqueAtualRow;
}

describe("gerarFechamento", () => {
  // O bug que originou o teste: quatro baixas da mesma nota viravam
  // "1 PALETES / 17 PALETES / 2 PALETES / 2 PALETES" em vez de somar.
  it("soma as movimentacoes do mesmo produto dentro da mesma nota", () => {
    const texto = gerarFechamento(
      [],
      [1, 17, 2, 2].map((pal) => mov({ quantidade: pal * 60, of_saida: "6100241084" })),
      1800,
      "Empresa",
      HOJE
    );

    expect(texto).toContain("6100241084 - 22 PALETES DE CREME DE LEITE");
    expect(texto).not.toContain("/ 17 PALETES");
  });

  it("mantem notas diferentes em linhas separadas", () => {
    const texto = gerarFechamento(
      [],
      [
        mov({ quantidade: 22 * 60, of_saida: "6100241084" }),
        mov({ quantidade: 11 * 60, of_saida: "6100241492" }),
      ],
      1800,
      "Empresa",
      HOJE
    );

    expect(texto).toContain("6100241084 - 22 PALETES DE CREME DE LEITE");
    expect(texto).toContain("6100241492 - 11 PALETES DE CREME DE LEITE");
  });

  it("separa o total de entradas do total de saidas", () => {
    const texto = gerarFechamento(
      [],
      [
        mov({ tipo: "entrada", quantidade: 10 * 60, nota_fiscal: "NF1" }),
        mov({ tipo: "saida", quantidade: 4 * 60, of_saida: "OF1" }),
      ],
      1800,
      "Empresa",
      HOJE
    );

    expect(texto).toContain("Total de entradas: 10 paletes");
    expect(texto).toContain("Total de saídas: 4 paletes");
  });

  it("ignora movimentacao de outro dia", () => {
    const ontem = new Date(HOJE);
    ontem.setDate(ontem.getDate() - 1);

    const texto = gerarFechamento(
      [],
      [mov({ quantidade: 5 * 60, of_saida: "OF1", created_at: ontem.toISOString() })],
      1800,
      "Empresa",
      HOJE
    );

    expect(texto).toContain("Saídas:\n• Nenhuma");
    expect(texto).toContain("Total de saídas: 0 paletes");
  });

  it("desconta o estoque da capacidade do armazem", () => {
    // 600 cx / 60 por palete = 10 paletes ocupados de 1800.
    const texto = gerarFechamento([linha("CREME DE LEITE", "")], [], 1800, "Empresa", HOJE);

    expect(texto).toContain("Total Geral: 10 paletes");
    expect(texto).toContain("Espaço disponível: 1.790 paletes");
  });

  it("nao conta produto sem palete na ocupacao do armazem", () => {
    const semPalete = { ...linha("SACO DE PO", ""), caixas_por_palete: null } as EstoqueAtualRow;

    const texto = gerarFechamento([semPalete], [], 1800, "Empresa", HOJE);

    expect(texto).toContain("Total Geral: 0 paletes");
    expect(texto).not.toContain("SACO DE PO");
  });
});
