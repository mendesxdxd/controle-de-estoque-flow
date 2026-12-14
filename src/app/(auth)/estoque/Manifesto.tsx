"use client";

import { useSyncExternalStore } from "react";
import { Icon } from "@iconify/react";
import { formatarMoeda, formatarNumero as fmt } from "@/lib/utils";
import { Aviso } from "./CamposMov";

export type ManifestoItem = {
  produto: string | null;
  codigo?: string | null;
  nfProduto?: string | null;
  nfPalete?: string | null;
  quantidade: number;
  detalhe?: string | null;
};

/** Linha de nota de palete: separada dos produtos porque conta CHEP, nao caixas. */
export type ManifestoPalete = {
  nf: string | null;
  /** Paletes CHEP (na entrada: escritos na NF; na saida: os que saem). */
  chep: number;
  detalhe?: string | null;
  /** Divergencia nota x fisico, para destacar. */
  aviso?: string | null;
};

type Props = {
  tipo: "entrada" | "saida";
  paletes?: ManifestoPalete[];
  /** Numero que identifica o documento: OF de entrada ou OF de saida. */
  documento: string | null;
  transportadora?: string | null;
  observacao?: string | null;
  itens: ManifestoItem[];
  /** Total de produtos, em caixas. */
  total: number;
  /** O mesmo total em paletes, so para conferir com a carga. */
  totalPaletes?: number;
  /** Valor total da carga (R$). Na entrada vem do que foi digitado; na saida,
   *  do R$/cx da nota de origem de cada linha. */
  valorTotal?: number | null;
  aviso?: string | null;
};


// A data do registro e "agora", mas o fuso do servidor e o do navegador podem cair
// em dias diferentes. Resolver so no cliente evita divergencia na hidratacao.
const semInscricao = () => () => {};
const dataNoCliente = () => new Date().toLocaleDateString("pt-BR");
const dataNoServidor = () => "";

function Linha({ label, valor, numero }: { label: string; valor: string | null; numero?: boolean }) {
  return (
    <div className="es-par">
      <span>{label}</span>
      <span className={numero && valor ? "es-forte" : undefined}>{valor || "—"}</span>
    </div>
  );
}

export default function Manifesto({
  tipo,
  documento,
  transportadora,
  observacao,
  itens,
  total,
  totalPaletes = 0,
  valorTotal,
  aviso,
  paletes = [],
}: Props) {
  const data = useSyncExternalStore(semInscricao, dataNoCliente, dataNoServidor);

  const entrada = tipo === "entrada";
  const preenchidos = itens.filter((i) => i.produto);

  return (
    <aside className="es-manifesto" aria-live="polite" aria-label="Manifesto da carga">
      <div className="flex items-center justify-between gap-2">
        <h3>MANIFESTO</h3>
        <span className="es-manifesto-selo">
          <Icon icon={entrada ? "tabler:arrow-down" : "tabler:arrow-up"} width={13} aria-hidden="true" />
          {entrada ? "Entrada" : "Saída"}
        </span>
      </div>

      <div className="es-manifesto-parte">
        <Linha label={entrada ? "OF" : "OF saída"} valor={documento} numero />
        <Linha label="Data" valor={data} />
        {entrada ? (
          <Linha label="Transportadora" valor={transportadora || null} />
        ) : (
          <Linha label="Observação" valor={observacao || null} />
        )}
      </div>

      <div className="es-manifesto-parte">
        {preenchidos.length === 0 ? (
          <p className="es-dica" style={{ margin: 0 }}>Nenhum produto preenchido ainda.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {preenchidos.map((item, i) => (
              <li key={i}>
                <div className="flex items-baseline justify-between gap-3" style={{ fontSize: 13.5 }}>
                  <span className="font-bold text-white min-w-0">{item.produto}</span>
                  <span className="es-forte shrink-0">{fmt(item.quantidade)}</span>
                </div>
                {(item.codigo || item.nfProduto || item.nfPalete) && (
                  <span className="es-detalhe">
                    {[item.codigo && `cód. ${item.codigo}`, item.nfProduto && `NF ${item.nfProduto}`, item.nfPalete && `NF pal ${item.nfPalete}`]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                )}
                {item.detalhe && <span className="es-detalhe">{item.detalhe}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>

      {paletes.length > 0 && (
        <div className="es-manifesto-parte">
          <ul className="flex flex-col gap-2.5">
            {paletes.map((p, i) => (
              <li key={i}>
                <div className="flex items-baseline justify-between gap-3" style={{ fontSize: 13.5 }}>
                  <span className="text-sky-300 font-semibold">{p.nf ? `NF palete ${p.nf}` : "Palete sem NF"}</span>
                  <span className="es-forte shrink-0">{fmt(p.chep)} CHEP</span>
                </div>
                {p.detalhe && <span className="es-detalhe">{p.detalhe}</span>}
                {p.aviso && <span className="es-detalhe" style={{ color: "#f4c374" }}>{p.aviso}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="pt-3.5">
        <div className="es-par">
          <span>Total de produtos</span>
          <span className="es-forte">{fmt(total)} caixas</span>
        </div>
        {totalPaletes > 0 && (
          <div className="es-par">
            <span />
            <span className="es-calculo" style={{ marginTop: 0 }}>= {fmt(totalPaletes)} pal</span>
          </div>
        )}
        {typeof valorTotal === "number" && valorTotal > 0 && (
          <div className="mt-3">
            <span className="es-dica">Valor total da carga</span>
            <span className="es-total">{formatarMoeda(valorTotal)}</span>
          </div>
        )}
      </div>

      {aviso && <Aviso tom="erro">{aviso}</Aviso>}
    </aside>
  );
}
