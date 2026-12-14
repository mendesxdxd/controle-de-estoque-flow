/**
 * Saida de produto digitada em CAIXAS.
 *
 * Ate 13/12/2026 a saida era digitada em paletes. Quem esta acostumado digita
 * "22" querendo dizer 22 paletes, e o sistema baixaria 22 caixas sem reclamar.
 * Como toda carga sai em palete fechado, caixa que nao fecha palete e o sinal
 * de que a unidade foi trocada.
 */

export type PaleteQuebrado = {
  /** Caixas, se o numero digitado era de paletes; null quando nao caberia no saldo. */
  seForPalete: number | null;
};

/**
 * Null quando esta tudo certo: palete fechado, produto sem palete, ou a saida
 * leva tudo o que resta na nota (a sobra solta tem que poder sair).
 */
export function paleteQuebrado(
  caixas: number,
  cxp: number | null | undefined,
  saldoCx: number
): PaleteQuebrado | null {
  if (!cxp || cxp <= 1 || !(caixas > 0)) return null;
  if (caixas % cxp === 0 || caixas === saldoCx) return null;
  const convertido = caixas * cxp;
  return { seForPalete: Number.isInteger(caixas) && convertido <= saldoCx ? convertido : null };
}
