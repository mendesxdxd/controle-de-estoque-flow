"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { EstoqueAtualRow, Movimentacao } from "@/types";
import { formatarMoeda } from "@/lib/utils";
import { paletesDe } from "@/lib/estoque";
import { gerarFechamento } from "@/lib/relatorios/fechamento";
import { gerarMensagem, montarCSV } from "@/lib/relatorios/exportar";
import { gerarPDF } from "@/lib/relatorios/pdf";
import ValorPrivado from "@/components/shared/ValorPrivado";

type Props = {
  rows: EstoqueAtualRow[];
  movimentacoes: Movimentacao[];
  podeFechamento: boolean;
  capacidadeArmazem: number;
  tenantNome: string;
};

/** O CSV em si vive em lib; aqui fica so o que depende do navegador. */
function baixarCSV(rows: EstoqueAtualRow[]) {
  const blob = new Blob(["﻿" + montarCSV(rows)], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const hoje = new Date().toLocaleDateString("pt-BR").replace(/\//g, "-");
  a.href = url;
  a.download = `estoque-${hoje}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function TabelaEstoqueAtual({ rows, movimentacoes, podeFechamento, capacidadeArmazem, tenantNome }: Props) {
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const valorTotal = rows.reduce((acc, r) => acc + Number(r.valor_estoque), 0);
  const totalPaletes = rows.reduce(
    (acc, r) => acc + (paletesDe(r.estoque_atual, r.caixas_por_palete) ?? 0),
    0
  );

  if (rows.length === 0) {
    return (
      <div className="glass-panel py-16 text-center">
        <p className="text-sm text-brand-light">Nenhum produto cadastrado.</p>
      </div>
    );
  }

  function showToast(msg: string) {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2500);
  }

  async function handleCopiar() {
    try {
      await navigator.clipboard.writeText(gerarMensagem(rows, valorTotal, totalPaletes));
      showToast("Relatório copiado!");
    } catch {}
  }

  async function handleCopiarFechamento() {
    try {
      await navigator.clipboard.writeText(gerarFechamento(rows, movimentacoes, capacidadeArmazem, tenantNome));
      showToast("Fechamento copiado!");
    } catch {}
  }

  return (
    <div className="flex flex-col gap-3">
      {typeof document !== "undefined" && createPortal(
        <div style={{ position: "fixed", top: 24, left: "50%", pointerEvents: "none", zIndex: 9999 }}>
          <div style={{
            transform: toastMsg ? "translateX(-50%) translateY(0)" : "translateX(-50%) translateY(-10px)",
            opacity: toastMsg ? 1 : 0,
            transition: "opacity 0.25s ease, transform 0.25s ease",
            background: "rgba(15,15,26,0.92)",
            border: "1px solid rgba(108,99,255,0.35)",
            color: "#c4beff",
            borderRadius: "10px",
            padding: "9px 20px",
            fontSize: "13px",
            fontWeight: 600,
            backdropFilter: "blur(10px)",
            whiteSpace: "nowrap",
            boxShadow: "0 8px 24px rgba(0,0,0,0.4)",
          }}>
            {toastMsg}
          </div>
        </div>,
        document.body
      )}
      <div className="flex justify-end gap-2 flex-wrap">
        {podeFechamento && (
          <button onClick={handleCopiarFechamento} className="btn-secondary flex items-center gap-2">
            <Icon icon="tabler:clipboard-copy" width={14} />
            Fechamento do dia
          </button>
        )}
        <button onClick={handleCopiar} className="btn-secondary flex items-center gap-2">
          <Icon icon="tabler:copy" width={14} />
          Copiar mensagem
        </button>
        <button
          onClick={() => baixarCSV(rows)}
          className="btn-secondary flex items-center gap-2"
        >
          <Icon icon="tabler:file-type-csv" width={14} />
          Exportar CSV
        </button>
        <button
          onClick={() => gerarPDF(rows, valorTotal, totalPaletes)}
          className="btn-secondary flex items-center gap-2"
        >
          <Icon icon="tabler:file-type-pdf" width={14} />
          Exportar PDF
        </button>
      </div>

      <div className="glass-table overflow-x-auto">
        <table className="w-full text-sm border-collapse min-w-[700px]">
          <thead>
            <tr className="table-header">
              <th className="table-th">Produto</th>
              <th className="table-th">Categoria</th>
              <th className="table-th">Unidade</th>
              <th className="table-th-right">Estoque Atual</th>
              <th className="table-th-right">Est. Mínimo</th>
              <th className="table-th-right">Custo Médio</th>
              <th className="table-th-right">Valor em Estoque</th>
              <th className="table-th">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const baixo = row.estoque_atual <= row.estoque_minimo;
              return (
                <tr
                  key={row.id}
                  className={`border-b border-brand-border/40 ${i % 2 === 0 ? "table-row-even" : "table-row-odd"}`}
                >
                  <td className="py-3 px-4 font-medium text-white">{row.nome}</td>
                  <td className="py-3 px-4 text-brand-medium">{row.categoria ?? "—"}</td>
                  <td className="py-3 px-4 text-brand-medium">{row.unidade}</td>
                  <td className={`py-3 px-4 text-right font-semibold td-num ${baixo ? "text-red-400" : "text-white"}`}>
                    {row.estoque_atual.toLocaleString("pt-BR")}
                    {row.caixas_por_palete && row.estoque_atual > 0 && (
                      <span className="block text-xs font-normal text-brand-medium">
                        {Number((row.estoque_atual / row.caixas_por_palete).toFixed(1)).toLocaleString("pt-BR")} pal.
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right text-brand-light td-num">{row.estoque_minimo.toLocaleString("pt-BR")}</td>
                  <td className="py-3 px-4 text-right text-brand-light td-num"><ValorPrivado>{formatarMoeda(Number(row.custo_medio))}</ValorPrivado></td>
                  <td className="py-3 px-4 text-right font-medium text-white td-num">
                    <ValorPrivado>{formatarMoeda(Number(row.valor_estoque))}</ValorPrivado>
                  </td>
                  <td className="py-3 px-4">
                    <span className={baixo ? "badge-status-baixo" : "badge-status-ok"}>
                      {baixo ? "Baixo" : "Ok"}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            {totalPaletes > 0 && (
              <tr className="border-t border-brand-border bg-brand-hover/20">
                <td colSpan={6} className="py-3 px-4 text-xs font-bold uppercase tracking-wider text-white text-right">
                  Total em paletes
                </td>
                <td className="py-3 px-4 text-right font-bold text-white td-num">
                  {Number(totalPaletes.toFixed(1)).toLocaleString("pt-BR")} pal.
                </td>
                <td />
              </tr>
            )}
            <tr className="border-t border-brand-border bg-brand-hover/20">
              <td colSpan={6} className="py-3 px-4 text-xs font-bold uppercase tracking-wider text-white text-right">
                Valor total em estoque
              </td>
              <td className="py-3 px-4 text-right font-bold text-white">
                <ValorPrivado>{formatarMoeda(valorTotal)}</ValorPrivado>
              </td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
