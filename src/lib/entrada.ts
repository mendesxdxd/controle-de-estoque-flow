/**
 * Validacao e montagem da entrada de uma OF (produtos + nota de palete).
 *
 * Regras (definidas com o usuario):
 * - Produto conta em CAIXAS. Palete fica so na nota de palete.
 * - O CHEP escrito na NF de palete e o saldo que precisa de saida.
 * - O fisico (quantidade e tipo) e so anotacao; nao mexe no saldo.
 * - Pode chegar palete sem nota (so PBR): registra o fisico com 0 CHEP.
 * - Com "NF obrigatoria" ligada, cada produto precisa da NF do produto.
 *
 * Fica fora do componente para poder ser testada sem a tela.
 */
import type { PaleteTipo } from "@/types";

export type ItemEntrada = {
  produto_id: string;
  numero: string;
  /** Caixas, como digitado. */
  quantidade: string;
  /** R$ por caixa, como digitado. */
  valor: string;
};

export type PaleteEntrada = {
  nf: string;
  /** CHEP escrito na NF, como digitado. */
  chep: string;
  /** Paletes no fisico, como esta no campo (digitado ou sugerido). */
  fisico: string;
  /** true quando o operador digitou o fisico (nao e so a sugestao). */
  fisicoEditado: boolean;
  tipo: PaleteTipo;
  /** Chegou palete sem NF de palete: so o fisico, 0 CHEP. */
  semNota: boolean;
};

export type NotaPayload = {
  tipo: "produto" | "palete";
  numero: string | null;
  nf_palete: string | null;
  produto_id: string | null;
  quantidade_inicial: number;
  valor_unitario: number;
  fisico_quantidade?: number | null;
  fisico_tipo?: PaleteTipo | null;
  observacao: string | null;
};

export type ResultadoEntrada = { erro: string } | { notas: NotaPayload[] };

/** Inteiro >= 0 escrito so com digitos; qualquer outra coisa e null. */
export function inteiroNaoNegativo(valor: string): number | null {
  const v = valor.trim();
  return /^\d+$/.test(v) ? Number(v) : null;
}

/** Linha de produto que o operador nem comecou a preencher. */
export function itemVazio(item: ItemEntrada): boolean {
  return !item.produto_id && !item.numero.trim() && !item.quantidade.trim() && !item.valor.trim();
}

/** A secao de palete vai gerar registro? */
export function temNotaPalete(p: PaleteEntrada): boolean {
  return p.semNota || !!p.nf.trim() || !!p.chep.trim();
}

export function montarEntrada(
  numeroOF: string,
  itens: ItemEntrada[],
  palete: PaleteEntrada,
  notaObrigatoria: boolean
): ResultadoEntrada {
  if (!numeroOF.trim()) return { erro: "Numero da OF e obrigatorio." };

  const comPalete = temNotaPalete(palete);

  // Fisico digitado a mao sem nenhuma nota de palete: antes isso sumia sem
  // aviso. O que veio so da sugestao (soma dos produtos) nao conta.
  if (!comPalete && palete.fisicoEditado && palete.fisico.trim()) {
    return {
      erro:
        "Você anotou paletes no físico, mas sem NF de palete. Preencha a NF e o CHEP da nota, " +
        "ou marque \"Chegou sem nota de palete\".",
    };
  }

  // Com nota de palete a entrada pode ser so de paletes: a linha de produto que
  // ninguem tocou nao conta.
  const itensValidos = comPalete ? itens.filter((i) => !itemVazio(i)) : itens;

  if (itensValidos.length === 0 && !comPalete) {
    return { erro: "Adicione um produto ou uma nota de palete." };
  }

  for (const item of itensValidos) {
    if (!item.produto_id) return { erro: "Selecione o produto em todas as linhas." };
    const cx = inteiroNaoNegativo(item.quantidade);
    if (!cx) return { erro: "A quantidade de caixas de cada produto deve ser um número inteiro maior que zero." };
    if (!(parseFloat(item.valor) > 0)) return { erro: "Informe o valor unitário (R$/caixa) de cada produto." };
    if (notaObrigatoria && !item.numero.trim()) {
      return { erro: "NF obrigatória: informe a NF do produto em todas as linhas." };
    }
  }

  const nfPalete = palete.semNota ? null : palete.nf.trim() || null;
  let notaPalete: NotaPayload | null = null;

  if (comPalete) {
    const fisico = palete.fisico.trim() ? inteiroNaoNegativo(palete.fisico) : null;
    if (palete.fisico.trim() && fisico === null) {
      return { erro: "A quantidade de paletes que chegou no físico deve ser um número inteiro." };
    }

    let chep: number;
    if (palete.semNota) {
      if (!fisico) return { erro: "Sem nota de palete, informe quantos paletes chegaram no físico." };
      chep = 0;
    } else {
      if (!nfPalete) return { erro: "Informe o número da NF de palete (ou marque \"Chegou sem nota de palete\")." };
      const c = inteiroNaoNegativo(palete.chep);
      if (c === null) return { erro: "Informe quantos paletes CHEP estão escritos na NF de palete (pode ser 0)." };
      chep = c;
    }

    notaPalete = {
      tipo: "palete",
      numero: nfPalete,
      nf_palete: null,
      produto_id: null,
      quantidade_inicial: chep,
      valor_unitario: 0,
      fisico_quantidade: fisico,
      fisico_tipo: fisico !== null ? palete.tipo : null,
      observacao: null,
    };
  }

  const notas: NotaPayload[] = itensValidos.map((item) => ({
    tipo: "produto",
    numero: item.numero.trim() || null,
    // Continua anotada no produto para as telas e buscas que ja mostram
    // "NF pal" ao lado de cada produto.
    nf_palete: nfPalete,
    produto_id: item.produto_id,
    quantidade_inicial: inteiroNaoNegativo(item.quantidade) ?? 0,
    valor_unitario: parseFloat(item.valor) || 0,
    observacao: null,
  }));

  if (notaPalete) notas.push(notaPalete);
  return { notas };
}
