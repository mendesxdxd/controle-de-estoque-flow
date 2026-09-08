import { EstoqueAtualRow } from "@/types";
import { formatarMoeda } from "@/lib/utils";
import { paletesDe } from "@/lib/estoque";

/** Uma casa decimal, sem o ",0" quando o numero e redondo. */
function umaCasa(n: number): string {
  return Number(n.toFixed(1)).toLocaleString("pt-BR");
}

/** Resumo curto do estoque, do jeito que vai colado numa conversa. */
export function gerarMensagem(
  rows: EstoqueAtualRow[],
  valorTotal: number,
  totalPaletes: number,
  hoje: Date = new Date()
): string {
  const linhas = rows.map((r) => {
    const pal = r.estoque_atual > 0 ? paletesDe(r.estoque_atual, r.caixas_por_palete) : null;
    const paletes = pal === null ? "" : ` (${umaCasa(pal)} pal.)`;
    const status = r.estoque_atual <= r.estoque_minimo ? " ⚠️" : "";
    return `• ${r.nome}: ${r.estoque_atual.toLocaleString("pt-BR")} ${r.unidade}${paletes}${status}`;
  });

  return [
    `*RELATÓRIO DE ESTOQUE*`,
    `_${hoje.toLocaleDateString("pt-BR")}_`,
    ``,
    ...linhas,
    ``,
    totalPaletes > 0 ? `*Total: ${umaCasa(totalPaletes)} paletes*` : null,
    `*Valor total: ${formatarMoeda(valorTotal)}*`,
  ]
    .filter((l) => l !== null)
    .join("\n");
}

const CABECALHO_CSV = [
  "Produto",
  "Categoria",
  "Unidade",
  "Estoque Atual",
  "Paletes",
  "Est. Mínimo",
  "Custo Médio (R$)",
  "Valor em Estoque (R$)",
  "Status",
];

/**
 * CSV para Excel brasileiro: separador `;` e virgula decimal, senao o Excel
 * em pt-BR joga tudo numa coluna so.
 */
export function montarCSV(rows: EstoqueAtualRow[]): string {
  const linhas = rows.map((r) => {
    const pal = r.estoque_atual > 0 ? paletesDe(r.estoque_atual, r.caixas_por_palete) : null;
    return [
      r.nome,
      r.categoria ?? "",
      r.unidade,
      r.estoque_atual,
      pal === null ? "" : Number(pal.toFixed(1)),
      r.estoque_minimo,
      Number(r.custo_medio).toFixed(2).replace(".", ","),
      Number(r.valor_estoque).toFixed(2).replace(".", ","),
      r.estoque_atual <= r.estoque_minimo ? "Baixo" : "Ok",
    ];
  });

  return [CABECALHO_CSV, ...linhas]
    .map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(";"))
    .join("\n");
}
