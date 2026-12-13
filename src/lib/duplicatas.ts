/**
 * Trava de duplicatas na entrada e na saida.
 *
 * Regra (definida com o usuario): NF ou OF que ja foi lancada nao entra de novo.
 * O que NAO e duplicata:
 * - a mesma NF em varias linhas do mesmo lancamento (16 + 6, carga mista);
 * - lancar so a nota de palete numa OF que ja tem os produtos;
 * - dar baixa so de paletes numa OF de saida que ja tem os produtos.
 *
 * Usada na tela (aviso enquanto digita) e no servidor (quem decide).
 */
import type { NotaTipo } from "@/types";

export type NotaLancada = {
  numero: string | null;
  tipo: NotaTipo;
  ofNumero: string;
  createdAt: string;
};

export type NotaNova = { tipo: NotaTipo; numero: string | null };

/**
 * A DANFE imprime "000.392.058" e o usuario digita "392058": e a mesma nota.
 * So numeros e pontos sao normalizados; qualquer outro texto fica como esta.
 */
export function normalizarNf(nf: string | null | undefined): string {
  const v = (nf ?? "").trim();
  if (!/^[\d.]+$/.test(v)) return v;
  return v.replace(/\./g, "").replace(/^0+(?=\d)/, "");
}

/** Formas em que a mesma NF pode estar gravada (para buscar no banco). */
export function variantesNf(nf: string | null | undefined): string[] {
  const v = (nf ?? "").trim();
  return v ? [...new Set([v, normalizarNf(v)])] : [];
}

function dia(iso: string): string {
  return new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

const nomeTipo = (t: NotaTipo) => (t === "palete" ? "NF de palete" : "NF de produto");

/** Mensagem da primeira duplicata da entrada, ou null se esta tudo certo. */
export function duplicataNaEntrada(
  numeroOF: string,
  novas: NotaNova[],
  lancadas: NotaLancada[]
): string | null {
  const of = numeroOF.trim();
  const daOf = lancadas.filter((n) => n.ofNumero.trim() === of);
  const produtoDaOf = daOf.find((n) => n.tipo === "produto");

  if (produtoDaOf && novas.some((n) => n.tipo === "produto")) {
    return `A OF ${of} já foi lançada em ${dia(produtoDaOf.createdAt)}. Confira o número.`;
  }

  const produtos = new Set(
    novas.filter((n) => n.tipo === "produto" && n.numero?.trim()).map((n) => normalizarNf(n.numero))
  );
  const paletes = novas.filter((n) => n.tipo === "palete");

  for (const p of paletes) {
    const nf = normalizarNf(p.numero);
    if (nf === "0") {
      return "NF de palete zerada. Se chegou sem nota, marque \"Chegou sem nota de palete\".";
    }
    if (nf && produtos.has(nf)) {
      return `A NF ${nf} está como produto e como palete. Uma das duas está errada.`;
    }
    if (!nf && daOf.some((n) => n.tipo === "palete" && !n.numero?.trim())) {
      return `A OF ${of} já tem um registro de palete sem nota. Para corrigir, use Editar no painel Paletes.`;
    }
  }
  const nfsPalete = paletes.map((p) => normalizarNf(p.numero));
  if (new Set(nfsPalete).size !== nfsPalete.length) {
    return "A mesma NF de palete está repetida nesta entrada.";
  }

  const porNf = new Map<string, NotaLancada>();
  for (const n of lancadas) {
    const nf = normalizarNf(n.numero);
    if (nf && !porNf.has(nf)) porNf.set(nf, n);
  }
  for (const n of novas) {
    const ja = porNf.get(normalizarNf(n.numero));
    if (ja) {
      return `A ${nomeTipo(n.tipo)} ${normalizarNf(n.numero)} já foi lançada em ${dia(ja.createdAt)}, na OF ${ja.ofNumero}.`;
    }
  }
  return null;
}

/** Aviso de OF de saida que ja teve produto lancado. */
export function mensagemOfSaidaRepetida(of: string, createdAt: string): string {
  return `A OF de saída ${of} já foi lançada em ${dia(createdAt)}. Confira o número. Se for para corrigir, estorne na Conferência.`;
}
