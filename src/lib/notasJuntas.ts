/**
 * Junta, so na tela, a nota de produto que foi lancada em duas linhas.
 *
 * Antes de a nota de palete existir, a mesma NF era dividida pelo palete
 * (1.360 cx com NF de palete + 510 cx sem). Para o operador e uma nota so, de
 * 1.870 cx. Os registros no banco continuam separados: cada saida e cada
 * movimentacao antiga aponta para a linha original.
 */
import type { Nota } from "@/types";

/** Nota como aparece na tela; `ids` sao os registros por tras dela. */
export type NotaJunta = Nota & { ids: string[] };

/** Agrupa mantendo a ordem em que cada chave apareceu pela primeira vez. */
export function agruparPor<T>(itens: T[], chave: (item: T) => string): T[][] {
  const grupos = new Map<string, T[]>();
  for (const item of itens) {
    const k = chave(item);
    const grupo = grupos.get(k);
    if (grupo) grupo.push(item);
    else grupos.set(k, [item]);
  }
  return [...grupos.values()];
}

/**
 * Notas de uma OF com as linhas repetidas somadas. Preco diferente nao junta
 * (o valor da carga ficaria errado), nem linha sem numero de NF.
 */
export function juntarNotas(notas: Nota[]): NotaJunta[] {
  return agruparPor(notas, (n) =>
    n.tipo === "produto" && n.produto_id && n.numero
      ? [n.of_id, n.produto_id, n.numero, Number(n.valor_unitario ?? 0)].join("|")
      : n.id
  ).map((partes) => ({
    ...partes[0],
    nf_palete: partes.find((p) => p.nf_palete)?.nf_palete ?? null,
    quantidade_inicial: partes.reduce((soma, p) => soma + Number(p.quantidade_inicial), 0),
    ids: partes.map((p) => p.id),
  }));
}

export type Parte = { notaId: string; saldo: number };

/**
 * De quais registros a quantidade sai. Usa um so quando ele da conta (o menor
 * que serve); senao esvazia do maior para o menor. Quem chama ja garantiu que
 * a quantidade cabe na soma dos saldos.
 */
export function repartir(partes: Parte[], quantidade: number): { nota_id: string; quantidade: number }[] {
  const porSaldo = [...partes].sort((a, b) => a.saldo - b.saldo);
  const unica = porSaldo.find((p) => p.saldo >= quantidade);
  if (unica) return [{ nota_id: unica.notaId, quantidade }];

  const saida: { nota_id: string; quantidade: number }[] = [];
  let falta = quantidade;
  for (const p of porSaldo.reverse()) {
    if (falta <= 0) break;
    const tira = Math.min(p.saldo, falta);
    if (tira > 0) saida.push({ nota_id: p.notaId, quantidade: tira });
    falta -= tira;
  }
  return saida;
}
