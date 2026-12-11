/**
 * Regras da nota de palete.
 *
 * A NF de palete diz quantos paletes CHEP vieram -- e e esse numero que precisa
 * de saida (CHEP e alugado e tem de voltar). O caminhao muitas vezes traz outra
 * coisa (ex.: a NF diz 16 CHEP e chegam 22 PBR). PBR nao precisa de saida, entao
 * o fisico fica so anotado, para a divergencia ficar visivel.
 */
import type { PaleteTipo } from "@/types";

/**
 * OF de saida usada nas baixas de CHEP do historico quando se sabe que saiu mas
 * nao por qual carregamento. Nao e um carregamento: nao se estorna em grupo.
 */
export const OF_DESCONHECIDA = "SEM OF (histórico)";

export type PaleteFisico = {
  /** Paletes CHEP escritos na NF (o saldo que precisa de saida). */
  chepNota: number;
  fisicoQuantidade: number | null | undefined;
  fisicoTipo: PaleteTipo | null | undefined;
};

/**
 * A nota bate com o que chegou? Sem fisico anotado nao ha como comparar, entao
 * nao acusa divergencia.
 */
export function paleteDiverge({ chepNota, fisicoQuantidade, fisicoTipo }: PaleteFisico): boolean {
  if (fisicoQuantidade == null || !fisicoTipo) return false;
  return fisicoTipo !== "CHEP" || Number(fisicoQuantidade) !== Number(chepNota);
}

/** "NF 16 CHEP · chegou 22 PBR", ou null quando nao ha divergencia. */
export function descreverDivergencia(p: PaleteFisico): string | null {
  if (!paleteDiverge(p)) return null;
  return `NF ${Number(p.chepNota)} CHEP · chegou ${Number(p.fisicoQuantidade)} ${p.fisicoTipo}`;
}

/** Nota de palete como vem do banco, com as saidas (baixas) embutidas. */
export type NotaPaleteBruta = {
  id: string;
  of_id?: string;
  conferir?: boolean | null;
  numero: string | null;
  quantidade_inicial: number | string;
  fisico_quantidade: number | string | null;
  fisico_tipo: PaleteTipo | null;
  created_at: string;
  ofs?: { numero: string } | null;
  nota_baixas?: { id: string; quantidade: number | string; of_saida: string | null; created_at: string }[] | null;
};

export type SaidaChep = { id: string; ofSaida: string | null; quantidade: number; createdAt: string };

export type LinhaPalete = {
  id: string;
  nf: string | null;
  ofEntrada: string | null;
  createdAt: string;
  chepNota: number;
  chepSaiu: number;
  emAberto: number;
  fisicoQuantidade: number | null;
  fisicoTipo: PaleteTipo | null;
  divergencia: string | null;
  saidas: SaidaChep[];
  /** Importada do historico: o CHEP e um palpite do padrao, falta conferir. */
  conferir: boolean;
  /** OFs de saida por onde os produtos deste caminhao sairam (pista para conferir). */
  pistas: string[];
};

export type ResumoPaletes = {
  linhas: LinhaPalete[];
  /** CHEP em aberto so das notas ja conferidas (o numero "de verdade"). */
  chepEmAberto: number;
  chepSaiu: number;
  notasAbertas: number;
  notasDivergentes: number;
  notasAConferir: number;
  /** CHEP em aberto das notas do historico ainda nao conferidas. */
  chepAConferir: number;
};

/**
 * Junta notas de palete e suas saidas no que o painel mostra. `pistasPorOf`
 * diz, por OF de entrada, em quais OFs de saida os produtos ja sairam.
 */
export function resumirNotasPalete(
  notas: NotaPaleteBruta[],
  pistasPorOf: Map<string, string[]> = new Map()
): ResumoPaletes {
  const linhas = notas.map((n): LinhaPalete => {
    const chepNota = Number(n.quantidade_inicial);
    const saidas = (n.nota_baixas ?? [])
      .map((b) => ({ id: b.id, ofSaida: b.of_saida, quantidade: Number(b.quantidade), createdAt: b.created_at }))
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
    const chepSaiu = saidas.reduce((s, b) => s + b.quantidade, 0);
    const fisicoQuantidade = n.fisico_quantidade == null ? null : Number(n.fisico_quantidade);
    return {
      id: n.id,
      nf: n.numero,
      ofEntrada: n.ofs?.numero ?? null,
      createdAt: n.created_at,
      chepNota,
      chepSaiu,
      emAberto: Math.max(0, chepNota - chepSaiu),
      fisicoQuantidade,
      fisicoTipo: n.fisico_tipo,
      divergencia: descreverDivergencia({ chepNota, fisicoQuantidade, fisicoTipo: n.fisico_tipo }),
      saidas,
      conferir: !!n.conferir,
      pistas: (n.of_id && pistasPorOf.get(n.of_id)) || [],
    };
  });

  const conferidas = linhas.filter((l) => !l.conferir);
  const aConferir = linhas.filter((l) => l.conferir);

  return {
    linhas,
    chepEmAberto: conferidas.reduce((s, l) => s + l.emAberto, 0),
    chepSaiu: linhas.reduce((s, l) => s + l.chepSaiu, 0),
    notasAbertas: conferidas.filter((l) => l.emAberto > 0).length,
    notasDivergentes: linhas.filter((l) => l.divergencia).length,
    notasAConferir: aConferir.length,
    chepAConferir: aConferir.reduce((s, l) => s + l.emAberto, 0),
  };
}

/**
 * A NF de palete costuma ser o numero seguinte ao da NF de produto
 * (391819 -> 391820). Serve so de sugestao no campo, nunca de valor gravado.
 */
export function sugerirNfPalete(nfProduto: string | null | undefined): string | null {
  const nf = (nfProduto ?? "").trim();
  if (!/^\d{1,15}$/.test(nf)) return null;
  return String(Number(nf) + 1);
}
