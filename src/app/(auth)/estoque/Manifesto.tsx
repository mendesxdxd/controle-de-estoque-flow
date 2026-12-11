"use client";

import { useSyncExternalStore } from "react";
import { Icon } from "@iconify/react";
import { formatarMoeda, formatarNumero as fmt } from "@/lib/utils";

export type ManifestoItem = {
  produto: string | null;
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
  total: number;
  /** Unidade do total: a entrada e lancada em caixas, a saida em paletes. */
  unidade: "caixas" | "paletes";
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

function Linha({ label, valor }: { label: string; valor: string | null }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="manifesto-label shrink-0">{label}</span>
      <span className={`manifesto-value text-right truncate ${valor ? "" : "opacity-40"}`}>
        {valor || "—"}
      </span>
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
  unidade,
  valorTotal,
  aviso,
  paletes = [],
}: Props) {
  const data = useSyncExternalStore(semInscricao, dataNoCliente, dataNoServidor);

  const entrada = tipo === "entrada";
  const preenchidos = itens.filter((i) => i.produto);

  return (
    <aside className="manifesto xl:sticky xl:top-4" aria-live="polite">
      <div className="flex items-center justify-between gap-2">
        <span className="manifesto-label">Manifesto</span>
        <span
          className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
            entrada
              ? "bg-emerald-500/15 text-emerald-400"
              : "bg-red-500/15 text-red-400"
          }`}
        >
          <Icon
            icon={entrada ? "tabler:arrow-down-circle" : "tabler:arrow-up-circle"}
            width={11}
            className="inline mr-1 -mt-px"
          />
          {entrada ? "Entrada" : "Saída"}
        </span>
      </div>

      <div className="manifesto-rule" />

      <div className="flex flex-col gap-2">
        <Linha label={entrada ? "OF" : "OF saída"} valor={documento} />
        <Linha label="Data" valor={data} />
        {entrada ? (
          <Linha label="Transp." valor={transportadora || null} />
        ) : (
          <Linha label="Obs." valor={observacao || null} />
        )}
      </div>

      <div className="manifesto-rule" />

      <div className="flex flex-col gap-2">
        <span className="manifesto-label">
          Itens {preenchidos.length > 0 && `(${preenchidos.length})`}
        </span>

        {preenchidos.length === 0 ? (
          <p className="text-xs text-brand-label">
            Nenhum item preenchido ainda.
          </p>
        ) : (
          <ul className="flex flex-col gap-2.5">
            {preenchidos.map((item, i) => (
              <li key={i} className="flex flex-col gap-0.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold text-white truncate">
                    {item.produto}
                  </span>
                  <span className="manifesto-value shrink-0 tabular-nums">
                    {fmt(item.quantidade)}
                  </span>
                </div>
                {(item.nfProduto || item.nfPalete || item.detalhe) && (
                  <div className="flex flex-wrap gap-x-2 text-[10px]" style={{ color: "#8B83FF" }}>
                    {item.nfProduto && <span className="font-mono">NF {item.nfProduto}</span>}
                    {item.nfPalete && <span className="font-mono">PAL {item.nfPalete}</span>}
                    {item.detalhe && <span className="font-mono">{item.detalhe}</span>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {paletes.length > 0 && (
        <>
          <div className="manifesto-rule" />
          <div className="flex flex-col gap-2">
            <span className="manifesto-label">Paletes CHEP</span>
            <ul className="flex flex-col gap-2.5">
              {paletes.map((p, i) => (
                <li key={i} className="flex flex-col gap-0.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold text-white truncate font-mono">
                      NF pal {p.nf || "—"}
                    </span>
                    <span className="manifesto-value shrink-0 tabular-nums">{fmt(p.chep)} CHEP</span>
                  </div>
                  {p.detalhe && (
                    <span className="text-[10px] font-mono" style={{ color: "#8B83FF" }}>{p.detalhe}</span>
                  )}
                  {p.aviso && (
                    <span className="text-[10px] font-mono text-amber-400">⚠ {p.aviso}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </>
      )}

      <div className="manifesto-rule" />

      <div className="flex items-end justify-between gap-2">
        <div className="flex flex-col">
          <span className="manifesto-label">Total</span>
          <span className="text-[10px] font-semibold" style={{ color: "#8B83FF" }}>
            em {unidade}
          </span>
        </div>
        <span className="manifesto-total">{fmt(total)}</span>
      </div>

      {typeof valorTotal === "number" && valorTotal > 0 && (
        <div className="flex items-end justify-between gap-2">
          <div className="flex flex-col">
            <span className="manifesto-label">Valor</span>
            <span className="text-[10px] font-semibold" style={{ color: "#8B83FF" }}>
              total da carga
            </span>
          </div>
          <span className="manifesto-total">{formatarMoeda(valorTotal)}</span>
        </div>
      )}

      {aviso && (
        <div className="mov-aviso">
          <Icon icon="tabler:alert-triangle" width={14} className="shrink-0" />
          <span>{aviso}</span>
        </div>
      )}
    </aside>
  );
}
