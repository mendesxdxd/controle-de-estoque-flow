"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { Produto, OrdemFrete, NotaSaldo } from "@/types";
import FormularioEntrada from "./FormularioEntrada";
import FormularioSaida from "./FormularioSaida";

export type Modo = "entrada" | "saida";

type Props = {
  modo: Modo;
  onModoChange: (modo: Modo) => void;
  produtos: Produto[];
  ofs: OrdemFrete[];
  saldos: NotaSaldo[];
  notaObrigatoria: boolean;
  onSucesso: (mensagem: string) => void;
};

const OPCOES: { tipo: Modo; label: string; icone: string }[] = [
  { tipo: "entrada", label: "Entrada", icone: "tabler:arrow-down" },
  { tipo: "saida", label: "Saída", icone: "tabler:arrow-up" },
];

export default function PainelMovimentacao({
  modo,
  onModoChange,
  produtos,
  ofs,
  saldos,
  notaObrigatoria,
  onSucesso,
}: Props) {
  // Remontar o formulario descarta o estado preenchido, como acontecia quando o
  // painel era fechado. E o que `onFechar` faz agora que o painel fica sempre aberto.
  const [resetKey, setResetKey] = useState(0);
  const limpar = () => setResetKey((k) => k + 1);

  return (
    <section className="es-painel" data-modo={modo}>
      <div className="es-topo">
        <div>
          <h2>Registrar movimentação</h2>
          <p>Preencha a carga e confira no manifesto.</p>
        </div>

        <div className="es-modos" role="group" aria-label="Tipo de movimentação">
          {OPCOES.map(({ tipo, label, icone }) => (
            <button key={tipo} type="button" aria-pressed={modo === tipo} onClick={() => onModoChange(tipo)}>
              <Icon icon={icone} width={17} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {modo === "entrada" ? (
        <FormularioEntrada
          key={`entrada-${resetKey}`}
          produtos={produtos}
          ofs={ofs}
          notaObrigatoria={notaObrigatoria}
          onFechar={limpar}
          onSucesso={() => onSucesso("Entrada registrada.")}
        />
      ) : (
        <FormularioSaida
          key={`saida-${resetKey}`}
          ofs={ofs}
          saldos={saldos}
          onFechar={limpar}
          onSucesso={() => onSucesso("Saída registrada.")}
        />
      )}
    </section>
  );
}
