/**
 * Conversao entre caixa e palete -- a regra de negocio que o sistema inteiro usa.
 *
 * O caso que importa e o produto sem `caixas_por_palete`: nele "quantos paletes"
 * simplesmente nao tem resposta, e o codigo espalhado respondia de tres formas
 * diferentes (contava 1 caixa como 1 palete, sumia da soma, ou arredondava).
 * Aqui cada comportamento tem um nome, para a escolha ser visivel em quem chama
 * em vez de ficar escondida num `? :`.
 */

/** Caixas por palete util: nulo, zero e negativo significam "nao paletizado". */
function cxpValido(cxp: number | null | undefined): number | null {
  return cxp && cxp > 0 ? cxp : null;
}

/**
 * Paletes equivalentes, ou `null` quando o produto nao e paletizado.
 * Use em somas de paletes (capacidade do armazem, total geral): produto sem
 * palete nao entra na conta, porque somar caixa com palete inventa estoque.
 */
export function paletesDe(caixas: number, cxp: number | null | undefined): number | null {
  const c = cxpValido(cxp);
  return c === null ? null : caixas / c;
}

/**
 * Paletes equivalentes, caindo para a propria quantidade quando o produto nao e
 * paletizado. Use ao exibir o saldo de uma linha, onde esconder a quantidade
 * seria pior do que mostra-la na unidade de origem.
 */
export function paletesOuCaixas(caixas: number, cxp: number | null | undefined): number {
  return paletesDe(caixas, cxp) ?? caixas;
}

/** Caminho inverso: quantas caixas ha em N paletes. */
export function caixasDe(paletes: number, cxp: number | null | undefined): number {
  const c = cxpValido(cxp);
  return c === null ? paletes : paletes * c;
}
