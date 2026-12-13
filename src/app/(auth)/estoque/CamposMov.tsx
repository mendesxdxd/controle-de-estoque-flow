import { ReactNode } from "react";
import { Icon } from "@iconify/react";

/** Bloco numerado do formulario (Carga, Produtos, Palete). */
export function Secao({
  numero,
  titulo,
  dica,
  palete = false,
  children,
}: {
  numero: string;
  titulo: string;
  dica?: string;
  /** Fundo azulado: tudo que e CHEP fica separado dos produtos. */
  palete?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="es-secao" data-palete={palete || undefined}>
      <div className="es-titulo">
        <span className="es-passo" aria-hidden="true">{numero}</span>
        <h3>{titulo}</h3>
        {dica && <span className="es-titulo-dica">{dica}</span>}
      </div>
      {children}
    </section>
  );
}

/** Aviso perto do campo. "erro" impede de salvar; "atencao" so informa. */
export function Aviso({ tom, children }: { tom: "erro" | "atencao"; children: ReactNode }) {
  return (
    <p className="es-aviso" data-tom={tom} role={tom === "erro" ? "alert" : "status"}>
      <Icon icon="tabler:alert-triangle" width={15} className="shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

/** Escolha entre poucas opcoes, sem abrir lista. */
export function Escolha<T extends string>({
  rotulo,
  opcoes,
  valor,
  onEscolher,
}: {
  rotulo: string;
  opcoes: readonly T[];
  valor: T | "";
  onEscolher: (v: T) => void;
}) {
  return (
    <div className="es-escolha" role="group" aria-label={rotulo}>
      {opcoes.map((o) => (
        <button key={o} type="button" aria-pressed={valor === o} onClick={() => onEscolher(o)}>
          {o}
        </button>
      ))}
    </div>
  );
}
