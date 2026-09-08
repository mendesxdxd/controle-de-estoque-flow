import { Icon } from "@iconify/react";

type Props = {
  /** Quantas linhas chegaram na tela. */
  carregadas: number;
  /** Quantas existem no banco (count exato, ignorando o limite). */
  total: number | null;
  /** O que esta sendo listado, para a frase fazer sentido: "movimentações". */
  registro: string;
};

/**
 * Avisa quando a consulta bateu no teto e a tela esta mostrando so parte dos
 * dados.
 *
 * Sem isso o limite falha do pior jeito possivel num sistema de estoque: nada
 * quebra, nenhum erro aparece, e os totais simplesmente ficam menores do que a
 * realidade -- alguem so descobre conferindo a mao.
 */
export default function AvisoTruncado({ carregadas, total, registro }: Props) {
  if (total === null || carregadas >= total) return null;

  return (
    <div className="mov-aviso" role="status">
      <Icon icon="tabler:alert-triangle" width={14} className="shrink-0" />
      <span>
        Mostrando {carregadas.toLocaleString("pt-BR")} de {total.toLocaleString("pt-BR")}{" "}
        {registro}. Os totais desta tela consideram só o que foi carregado.
      </span>
    </div>
  );
}
