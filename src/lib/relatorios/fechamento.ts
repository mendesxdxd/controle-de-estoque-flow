import { EstoqueAtualRow, Movimentacao } from "@/types";
import { paletesDe, paletesOuCaixas } from "@/lib/estoque";

/**
 * Mensagem de fechamento do dia (a que vai para o WhatsApp): o que entrou, o
 * que saiu, o estoque parado no armazem e a capacidade restante.
 *
 * A data entra por parametro para o teste poder fixar o dia; em producao ela e
 * simplesmente "agora".
 */
export function gerarFechamento(
  rows: EstoqueAtualRow[],
  movimentacoes: Movimentacao[],
  capacidadeArmazem: number,
  tenantNome: string,
  hoje: Date = new Date()
): string {
  const hojeStr = hoje.toLocaleDateString("pt-BR");

  const movsHoje = movimentacoes.filter((m) => {
    const d = new Date(m.created_at);
    return (
      d.getDate() === hoje.getDate() &&
      d.getMonth() === hoje.getMonth() &&
      d.getFullYear() === hoje.getFullYear()
    );
  });

  // Palete inteiro: a mensagem e lida por pessoa conferindo carga, e "16,67
  // paletes" nao ajuda ninguem no portao do armazem.
  function paletesInteiros(m: Movimentacao): number {
    return Math.round(paletesOuCaixas(m.quantidade, m.produtos?.caixas_por_palete));
  }

  function linhasPorNota(tipo: "entrada" | "saida"): { linhas: string[]; totalPaletes: number } {
    const porNota: Record<string, { nota: string; produtos: Map<string, number> }> = {};
    const semNota = new Map<string, number>();
    let totalPaletes = 0;

    movsHoje
      .filter((m) => m.tipo === tipo)
      .forEach((m) => {
        const paletes = paletesInteiros(m);
        totalPaletes += paletes;
        const nome = m.produtos?.nome?.toUpperCase() ?? "DESCONHECIDO";

        // A saida agrupa pela OF do carregamento; nota_fiscal, numa saida,
        // guarda a OF de origem do estoque e listaria uma linha por nota.
        // As saidas antigas nao tem of_saida, entao nota_fiscal e o fallback:
        // era ali que a OF de saida era digitada no sistema anterior.
        const chave = tipo === "saida" ? m.of_saida ?? m.nota_fiscal : m.nota_fiscal;

        // Varias baixas/entradas do mesmo produto na mesma nota somam numa
        // linha so -- antes cada movimentacao virava um pedaco separado
        // (ex: "1 PALETES / 17 PALETES / 2 PALETES" em vez de "22 PALETES").
        if (chave) {
          if (!porNota[chave]) porNota[chave] = { nota: chave, produtos: new Map() };
          porNota[chave].produtos.set(nome, (porNota[chave].produtos.get(nome) ?? 0) + paletes);
        } else {
          semNota.set(nome, (semNota.get(nome) ?? 0) + paletes);
        }
      });

    const linhasNota = Object.values(porNota).map(({ nota, produtos }) => {
      const itens = Array.from(produtos.entries()).map(([nome, pal]) => `${pal} PALETES DE ${nome}`);
      return `${nota} - ${itens.join(" / ")}`;
    });
    const linhasSemNota = Array.from(semNota.entries()).map(
      ([nome, pal]) => `• ${pal} PALETES DE ${nome}`
    );

    return { linhas: [...linhasNota, ...linhasSemNota], totalPaletes };
  }

  const { linhas: linhasEntradas, totalPaletes: totalEntradas } = linhasPorNota("entrada");
  const { linhas: linhasSaidas, totalPaletes: totalSaidas } = linhasPorNota("saida");

  if (linhasEntradas.length === 0) linhasEntradas.push("• Nenhuma");
  if (linhasSaidas.length === 0) linhasSaidas.push("• Nenhuma");

  // Produto sem palete nao entra: a conta e de ocupacao do armazem, e caixa
  // solta nao ocupa posicao de palete.
  const totalPaletes = rows.reduce((acc, r) => acc + (paletesDe(r.estoque_atual, r.caixas_por_palete) ?? 0), 0);
  const espacoDisponivel = capacidadeArmazem - totalPaletes;

  const linhasEstoque = rows
    .map((r) => ({ row: r, pal: paletesDe(r.estoque_atual, r.caixas_por_palete) }))
    .filter(({ row, pal }) => pal !== null && row.estoque_atual > 0)
    .map(({ row, pal }) => {
      const paletes = umaCasa(pal!);
      const cx = row.estoque_atual.toLocaleString("pt-BR");
      return `${emojiProduto(row.nome)} ${row.nome.toUpperCase()}: ${paletes} paletes (${cx} cx)\n`;
    });

  return [
    `*FECHAMENTO ${tenantNome.toUpperCase()} - ${hojeStr}*`,
    ``,
    `📦 Movimentação do dia`,
    `Total de entradas: ${totalEntradas.toLocaleString("pt-BR")} paletes`,
    `Total de saídas: ${totalSaidas.toLocaleString("pt-BR")} paletes`,
    ``,
    `Entradas:`,
    ...linhasEntradas,
    ``,
    `Saídas:`,
    ...linhasSaidas,
    ``,
    `🏭 Estoque no Armazém`,
    ``,
    ...linhasEstoque,
    ``,
    `🚩 Totais e Capacidade`,
    `Total Geral: ${umaCasa(totalPaletes)} paletes`,
    `Espaço disponível: ${umaCasa(espacoDisponivel)} paletes`,
  ].join("\n");
}

/** Uma casa decimal, sem o ",0" quando o numero e redondo. */
function umaCasa(n: number): string {
  return Number(n.toFixed(1)).toLocaleString("pt-BR");
}

export function emojiProduto(nome: string): string {
  const n = nome.toUpperCase();
  if (n.includes("CREME")) return "🥫";
  if (n.includes("LEITE")) return "🥛";
  if (n.includes("MANTEIGA") || n.includes("BUTTER")) return "🧈";
  if (n.includes("IOGURTE") || n.includes("YOGURT")) return "🫙";
  if (n.includes("QUEIJO") || n.includes("CHEESE")) return "🧀";
  return "📦";
}
