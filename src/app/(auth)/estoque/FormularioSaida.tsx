"use client";

import { useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { OrdemFrete, NotaSaldo } from "@/types";
import { caixasDe, paletesOuCaixas } from "@/lib/estoque";
import { registrarSaidaMultiNota } from "@/app/(auth)/ordens-frete/actions";
import Manifesto, { ManifestoItem, ManifestoPalete } from "./Manifesto";
import { formatarNumero as fmt, formatarMoeda as fmtMoeda } from "@/lib/utils";
import { descreverDivergencia } from "@/lib/paletes";

type Props = {
  ofs: OrdemFrete[];
  saldos: NotaSaldo[];
  onFechar: () => void;
  onSucesso?: () => void;
};

type NotaDisp = {
  notaId: string;
  produtoId: string;
  produtoNome: string;
  ofId: string;
  ofNumero: string;
  nfProduto: string | null;
  nfPalete: string | null;
  cxp: number | null;
  saldoCx: number;
  /** R$ por caixa, informado na entrada da carga. */
  valorUnitario: number;
};

/** Uma linha do carregamento: qual produto, de qual nota e quanto sai dela. */
type LinhaSaida = {
  // id estavel de UI: sem ele, remover uma linha do meio faz o React reconciliar
  // pela posicao e o foco/estado do input vaza para a linha vizinha.
  uid: number;
  produtoId: string;
  notaId: string;
  quantidade: string;
};
/** NF de palete com CHEP em aberto (o unico palete que precisa de saida). */
type NotaPaleteDisp = {
  notaId: string;
  ofId: string;
  ofNumero: string;
  nf: string | null;
  saldo: number;
  inicial: number;
  divergencia: string | null;
  /** Historico ainda nao conferido: vai para o fim da lista. */
  conferir: boolean;
};

type LinhaPalete = {
  uid: number;
  notaId: string;
  quantidade: string;
};

let seqLinha = 0;
function novaLinha(): LinhaSaida {
  return { uid: seqLinha++, produtoId: "", notaId: "", quantidade: "" };
}
function novaLinhaPalete(notaId = ""): LinhaPalete {
  return { uid: seqLinha++, notaId, quantidade: "" };
}

/** Linha de produto que ninguem tocou: nao conta numa saida so de paletes. */
function linhaVazia(l: LinhaSaida): boolean {
  return !l.produtoId && !l.notaId && !l.quantidade.trim();
}

export default function FormularioSaida({ ofs, saldos, onFechar, onSucesso }: Props) {
  const [ofSaida, setOfSaida] = useState("");
  const [linhas, setLinhas] = useState<LinhaSaida[]>(() => [novaLinha()]);
  const [linhasPalete, setLinhasPalete] = useState<LinhaPalete[]>([]);
  const [observacao, setObservacao] = useState("");
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  // Trava sincrona contra duplo clique (ver FormularioEntrada).
  const enviandoRef = useRef(false);

  const saldoPorNota = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of saldos) m.set(s.nota_id, Number(s.saldo));
    return m;
  }, [saldos]);

  // Notas de produto com saldo > 0 (achatadas com a OF de origem).
  const notasDisp = useMemo(() => {
    const arr: NotaDisp[] = [];
    for (const of of ofs) {
      for (const n of of.notas ?? []) {
        if (n.tipo !== "produto" || !n.produto_id) continue;
        const saldoCx = saldoPorNota.get(n.id) ?? 0;
        if (saldoCx <= 0) continue;
        arr.push({
          notaId: n.id,
          produtoId: n.produto_id,
          produtoNome: n.produtos?.nome ?? "Produto",
          ofId: of.id,
          ofNumero: of.numero,
          nfProduto: n.numero,
          nfPalete: n.nf_palete,
          cxp: n.produtos?.caixas_por_palete ?? null,
          saldoCx,
          valorUnitario: Number(n.valor_unitario ?? 0),
        });
      }
    }
    return arr;
  }, [ofs, saldoPorNota]);

  // NFs de palete com CHEP ainda a dar saida.
  const notasPalete = useMemo(() => {
    const arr: NotaPaleteDisp[] = [];
    for (const of of ofs) {
      for (const n of of.notas ?? []) {
        if (n.tipo !== "palete") continue;
        const saldo = saldoPorNota.get(n.id) ?? 0;
        if (saldo <= 0) continue;
        arr.push({
          notaId: n.id,
          ofId: of.id,
          ofNumero: of.numero,
          nf: n.numero,
          saldo,
          inicial: Number(n.quantidade_inicial),
          divergencia: descreverDivergencia({
            chepNota: Number(n.quantidade_inicial),
            fisicoQuantidade: n.fisico_quantidade,
            fisicoTipo: n.fisico_tipo,
          }),
          conferir: !!n.conferir,
        });
      }
    }
    return arr;
  }, [ofs, saldoPorNota]);

  const notaPaletePorId = useMemo(() => {
    const m = new Map<string, NotaPaleteDisp>();
    for (const n of notasPalete) m.set(n.notaId, n);
    return m;
  }, [notasPalete]);

  const notaPorId = useMemo(() => {
    const m = new Map<string, NotaDisp>();
    for (const n of notasDisp) m.set(n.notaId, n);
    return m;
  }, [notasDisp]);

  const produtos = useMemo(() => {
    const m = new Map<string, string>();
    for (const n of notasDisp) m.set(n.produtoId, n.produtoNome);
    return [...m.entries()]
      .map(([id, nome]) => ({ id, nome }))
      .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }, [notasDisp]);

  const notasUsadas = new Set(linhas.map((l) => l.notaId).filter(Boolean));
  const todasNotasUsadas = notasUsadas.size >= notasDisp.length;

  function atualizarLinha(index: number, campo: keyof LinhaSaida, valor: string) {
    setLinhas((prev) =>
      prev.map((l, i) => {
        if (i !== index) return l;
        // Trocar o produto invalida a nota escolhida, que era de outro produto.
        if (campo === "produtoId") return { ...l, produtoId: valor, notaId: "" };
        return { ...l, [campo]: valor };
      })
    );
  }

  /** Saldo da nota da linha, em paletes. */
  function saldoDaLinha(linha: LinhaSaida): number {
    const nota = notaPorId.get(linha.notaId);
    return nota ? paletesOuCaixas(nota.saldoCx, nota.cxp) : 0;
  }

  function excedeuLinha(linha: LinhaSaida): boolean {
    if (!linha.notaId) return false;
    return (Number(linha.quantidade) || 0) > saldoDaLinha(linha) + 1e-9;
  }

  // ---- Paletes CHEP ----
  const notasPaleteUsadas = new Set(linhasPalete.map((l) => l.notaId).filter(Boolean));
  const todasNotasPaleteUsadas = notasPaleteUsadas.size >= notasPalete.length;
  // OFs de origem dos produtos desta saida: a NF de palete delas aparece primeiro.
  const ofsDosProdutos = new Set(
    linhas.map((l) => notaPorId.get(l.notaId)?.ofId).filter((id): id is string => !!id)
  );

  function opcoesPalete(linha: LinhaPalete): NotaPaleteDisp[] {
    return notasPalete
      .filter((n) => n.notaId === linha.notaId || !notasPaleteUsadas.has(n.notaId))
      // Mesma OF dos produtos primeiro; depois as conferidas; o historico a
      // conferir por ultimo, para nao poluir o dia a dia.
      .sort(
        (a, b) =>
          Number(ofsDosProdutos.has(b.ofId)) - Number(ofsDosProdutos.has(a.ofId)) ||
          Number(a.conferir) - Number(b.conferir)
      );
  }

  function adicionarLinhaPalete() {
    // Ja sugere a NF de palete da OF de um produto da saida, se ainda livre.
    const sugerida = notasPalete.find(
      (n) => ofsDosProdutos.has(n.ofId) && !notasPaleteUsadas.has(n.notaId)
    );
    setLinhasPalete((prev) => [...prev, novaLinhaPalete(sugerida?.notaId ?? "")]);
  }

  function atualizarLinhaPalete(index: number, campo: "notaId" | "quantidade", valor: string) {
    setLinhasPalete((prev) => prev.map((l, i) => (i === index ? { ...l, [campo]: valor } : l)));
  }

  function excedeuPalete(linha: LinhaPalete): boolean {
    const nota = notaPaletePorId.get(linha.notaId);
    if (!nota) return false;
    return (Number(linha.quantidade) || 0) > nota.saldo;
  }

  const paletesManifesto: ManifestoPalete[] = linhasPalete
    .filter((l) => l.notaId)
    .map((l) => {
      const nota = notaPaletePorId.get(l.notaId)!;
      return {
        nf: nota.nf,
        chep: Number(l.quantidade) || 0,
        detalhe: `OF ${nota.ofNumero} · em aberto ${fmt(nota.saldo)}`,
      };
    });

  const totalPaletes = linhas.reduce((soma, l) => soma + (Number(l.quantidade) || 0), 0);
  const algumaExcede = linhas.some(excedeuLinha) || linhasPalete.some(excedeuPalete);

  const itensManifesto: ManifestoItem[] = linhas
    .filter((l) => l.notaId)
    .map((l) => {
      const nota = notaPorId.get(l.notaId)!;
      const qtd = Number(l.quantidade) || 0;
      return {
        produto: nota.produtoNome,
        nfProduto: nota.nfProduto,
        nfPalete: nota.nfPalete,
        quantidade: qtd,
        detalhe: `OF ${nota.ofNumero}${nota.cxp && qtd > 0 ? ` · = ${fmt(caixasDe(qtd, nota.cxp))} cx` : ""}`,
      };
    });

  // Valor da carga que esta saindo: o R$/cx vem da nota de entrada de cada linha.
  const valorTotal = linhas.reduce((soma, l) => {
    const nota = notaPorId.get(l.notaId);
    if (!nota || nota.valorUnitario <= 0) return soma;
    const qtd = Number(l.quantidade) || 0;
    return soma + caixasDe(qtd, nota.cxp) * nota.valorUnitario;
  }, 0);

  async function handleSubmit(e: React.SyntheticEvent) {
    e.preventDefault();
    if (enviandoRef.current) return;
    setErro("");

    if (!ofSaida.trim()) {
      setErro("Numero da OF de saida e obrigatorio.");
      return;
    }

    // Saida so de paletes: a linha de produto em branco nao conta.
    const linhasProduto = linhasPalete.length > 0 ? linhas.filter((l) => !linhaVazia(l)) : linhas;

    if (linhasProduto.length === 0 && linhasPalete.length === 0) {
      setErro("Adicione um produto ou paletes CHEP.");
      return;
    }

    for (const linha of linhasPalete) {
      const nota = notaPaletePorId.get(linha.notaId);
      if (!nota) {
        setErro("Selecione a NF de palete em todas as linhas de paletes.");
        return;
      }
      const qtd = Number(linha.quantidade);
      if (!Number.isInteger(qtd) || qtd <= 0) {
        setErro("A quantidade de paletes CHEP deve ser um número inteiro maior que zero.");
        return;
      }
      if (qtd > nota.saldo) {
        setErro(`A NF de palete ${nota.nf ?? ""} só tem ${fmt(nota.saldo)} CHEP em aberto.`);
        return;
      }
    }

    for (const linha of linhasProduto) {
      if (!linha.produtoId) {
        setErro("Selecione o produto em todas as linhas.");
        return;
      }
      if (!linha.notaId) {
        setErro("Selecione a OF em todas as linhas.");
        return;
      }
      const qtd = Number(linha.quantidade);
      if (!qtd || qtd <= 0) {
        setErro("A quantidade de cada linha deve ser maior que zero.");
        return;
      }
      if (qtd > saldoDaLinha(linha) + 1e-9) {
        const nota = notaPorId.get(linha.notaId)!;
        setErro(`Saldo insuficiente na OF ${nota.ofNumero}. Disponivel: ${fmt(saldoDaLinha(linha))} paletes.`);
        return;
      }
    }

    const itens = [
      ...linhasProduto.map((linha) => {
        const nota = notaPorId.get(linha.notaId)!;
        const qtd = Number(linha.quantidade);
        return {
          nota_id: linha.notaId,
          quantidade: caixasDe(qtd, nota.cxp),
        };
      }),
      // Nota de palete: a baixa e direto em paletes CHEP, sem conversao.
      ...linhasPalete.map((linha) => ({
        nota_id: linha.notaId,
        quantidade: Number(linha.quantidade),
      })),
    ];

    enviandoRef.current = true;
    setSalvando(true);
    try {
      const resultado = await registrarSaidaMultiNota({
        itens,
        observacao: observacao.trim() || null,
        of_saida: ofSaida.trim(),
      });
      if (resultado?.erro) {
        setErro(resultado.erro);
        return;
      }
      onFechar();
      onSucesso?.();
    } finally {
      enviandoRef.current = false;
      setSalvando(false);
    }
  }

  if (notasDisp.length === 0 && notasPalete.length === 0) {
    return (
      <div className="empty-state">
        <span className="text-brand-muted"><Icon icon="tabler:package-off" width={32} /></span>
        <p className="empty-state-text">
          Nenhum produto nem palete CHEP com saldo disponível para saída.
          <br />
          Registre uma entrada para liberar saldo.
        </p>
      </div>
    );
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_280px]">
      <form onSubmit={handleSubmit} className="mov-form flex flex-col gap-5 min-w-0">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-5 max-w-2xl">
          <div className="rom-campo">
            <label htmlFor="saida-of" className="rom-label">OF de saída</label>
            <input
              id="saida-of"
              type="text"
              value={ofSaida}
              onChange={(e) => setOfSaida(e.target.value)}
              className="rom-input"
              placeholder="Ex: 6100189261"
            />
          </div>
          <div className="rom-campo">
            <label htmlFor="saida-obs" className="rom-label">
              Observação <span className="normal-case tracking-normal font-normal">(opcional)</span>
            </label>
            <input
              id="saida-obs"
              type="text"
              value={observacao}
              onChange={(e) => setObservacao(e.target.value)}
              className="rom-input rom-texto"
              placeholder="Ex: Caminhão placa ABC-1234"
            />
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          <label className="rom-label">Produtos / Notas de origem</label>

          <div className="mov-grid-saida mov-grid-head rom-cabecalho">
            <span className="mov-col-label">Item</span>
            <span className="mov-col-label">Produto</span>
            <span className="mov-col-label">Ordem de Frete</span>
            <span className="mov-col-label">Qtd (pal)</span>
            <span className="sr-only">Ações</span>
          </div>

          {linhas.map((linha, index) => {
            const nota = notaPorId.get(linha.notaId) ?? null;
            const saldo = saldoDaLinha(linha);
            const excedeu = excedeuLinha(linha);
            const qtd = Number(linha.quantidade) || 0;

            // Notas do produto da linha, tirando as ja usadas em outras linhas.
            const opcoesNota = notasDisp.filter(
              (n) =>
                n.produtoId === linha.produtoId &&
                (n.notaId === linha.notaId || !notasUsadas.has(n.notaId))
            );

            return (
              <div key={linha.uid} className="rom-linha flex flex-col gap-2">
                <div className="mov-grid-saida">
                  <div className="flex items-center gap-2">
                    <span className="mov-col-label mov-label-linha">Item</span>
                    <span className="rom-num">{String(index + 1).padStart(2, "0")}</span>
                  </div>

                  <div className="flex flex-col gap-1 min-w-0">
                    <span className="mov-col-label mov-label-linha">Produto</span>
                    <select
                      value={linha.produtoId}
                      onChange={(e) => atualizarLinha(index, "produtoId", e.target.value)}
                      className="rom-input rom-texto"
                      aria-label={`Produto da linha ${index + 1}`}
                    >
                      <option value="">Selecione...</option>
                      {produtos.map((p) => (
                        <option key={p.id} value={p.id}>{p.nome}</option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-col gap-1 min-w-0">
                    <span className="mov-col-label mov-label-linha">Ordem de Frete</span>
                    <select
                      value={linha.notaId}
                      onChange={(e) => atualizarLinha(index, "notaId", e.target.value)}
                      disabled={!linha.produtoId}
                      className="rom-input rom-texto disabled:opacity-40"
                      aria-label={`Ordem de frete da linha ${index + 1}`}
                    >
                      <option value="">{linha.produtoId ? "Selecione a OF..." : "Escolha o produto"}</option>
                      {opcoesNota.map((n) => (
                        <option key={n.notaId} value={n.notaId}>
                          OF {n.ofNumero}
                          {n.nfProduto ? ` • NF ${n.nfProduto}` : ""}
                          {n.nfPalete ? ` • PAL ${n.nfPalete}` : ""} • {fmt(paletesOuCaixas(n.saldoCx, n.cxp))} pal
                          {n.valorUnitario > 0 ? ` • ${fmtMoeda(n.valorUnitario)}/cx` : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-col gap-1 min-w-0">
                    <span className="mov-col-label mov-label-linha">Qtd (paletes)</span>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={linha.quantidade}
                      onChange={(e) => atualizarLinha(index, "quantidade", e.target.value)}
                      className="rom-input text-right"
                      placeholder="0"
                      aria-invalid={excedeu}
                      aria-label={`Quantidade da linha ${index + 1}`}
                    />
                  </div>

                  <div className="flex justify-end">
                    {linhas.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setLinhas((prev) => prev.filter((_, i) => i !== index))}
                        className="mov-icon-btn"
                        title="Remover"
                        aria-label={`Remover a linha ${index + 1}`}
                      >
                        <Icon icon="tabler:trash" width={14} />
                      </button>
                    )}
                  </div>
                </div>

                {nota && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="mov-chip" data-excedido={excedeu}>
                      <Icon icon={excedeu ? "tabler:alert-triangle" : "tabler:stack-2"} width={12} aria-hidden="true" />
                      Disponível: {fmt(saldo)} paletes
                    </span>
                    {nota.cxp && qtd > 0 && (
                      <span className="text-[10px] font-mono text-brand-primary">
                        = {fmt(caixasDe(qtd, nota.cxp))} caixas
                      </span>
                    )}
                    {nota.valorUnitario > 0 && qtd > 0 && (
                      <span className="text-[10px] font-mono text-brand-light">
                        = {fmtMoeda(caixasDe(qtd, nota.cxp) * nota.valorUnitario)}
                      </span>
                    )}
                  </div>
                )}

                {excedeu && (
                  <p className="mov-aviso" role="alert">
                    <Icon icon="tabler:alert-triangle" width={14} className="shrink-0" />
                    Excede o saldo desta nota em {fmt(qtd - saldo)} paletes.
                  </p>
                )}
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => setLinhas((prev) => [...prev, novaLinha()])}
            disabled={todasNotasUsadas}
            className="btn-action flex items-center gap-1.5 w-fit rounded-lg px-1 py-1 disabled:opacity-40 disabled:pointer-events-none"
            title={todasNotasUsadas ? "Todas as notas com saldo já estão nesta saída." : undefined}
          >
            <Icon icon="tabler:plus" width={13} aria-hidden="true" />
            Adicionar produto
          </button>
        </div>

        {/* Paletes CHEP: so o CHEP escrito na NF de palete precisa de saida. */}
        <div className="flex flex-col gap-2.5">
          <label className="rom-label">
            Paletes CHEP{" "}
            <span className="normal-case tracking-normal font-normal">
              (saída na NF de palete; PBR não precisa)
            </span>
          </label>

          {linhasPalete.length > 0 && (
            <div className="mov-grid-saida mov-grid-head rom-cabecalho">
              <span className="mov-col-label">Item</span>
              <span className="mov-col-label">Tipo</span>
              <span className="mov-col-label">NF de palete</span>
              <span className="mov-col-label">Qtd (CHEP)</span>
              <span className="sr-only">Ações</span>
            </div>
          )}

          {linhasPalete.map((linha, index) => {
            const nota = notaPaletePorId.get(linha.notaId) ?? null;
            const excedeu = excedeuPalete(linha);
            const qtd = Number(linha.quantidade) || 0;

            return (
              <div key={linha.uid} className="rom-linha flex flex-col gap-2">
                <div className="mov-grid-saida">
                  <div className="flex items-center gap-2">
                    <span className="mov-col-label mov-label-linha">Item</span>
                    <span className="rom-num">P{index + 1}</span>
                  </div>

                  <div className="flex items-center gap-2 min-w-0">
                    <span className="mov-col-label mov-label-linha">Tipo</span>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-sky-400">CHEP</span>
                  </div>

                  <div className="flex flex-col gap-1 min-w-0">
                    <span className="mov-col-label mov-label-linha">NF de palete</span>
                    <select
                      value={linha.notaId}
                      onChange={(e) => atualizarLinhaPalete(index, "notaId", e.target.value)}
                      className="rom-input rom-texto"
                      aria-label={`NF de palete da linha P${index + 1}`}
                    >
                      <option value="">Selecione a NF de palete...</option>
                      {opcoesPalete(linha).map((n) => (
                        <option key={n.notaId} value={n.notaId}>
                          NF pal {n.nf ?? "—"} • OF {n.ofNumero} • {fmt(n.saldo)} de {fmt(n.inicial)} CHEP
                          {ofsDosProdutos.has(n.ofId) ? " • mesma OF" : ""}
                          {n.conferir ? " • a conferir" : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-col gap-1 min-w-0">
                    <span className="mov-col-label mov-label-linha">Qtd (CHEP)</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={linha.quantidade}
                      onChange={(e) => atualizarLinhaPalete(index, "quantidade", e.target.value)}
                      className="rom-input text-right"
                      placeholder="0"
                      aria-invalid={excedeu}
                      aria-label={`Quantidade de paletes CHEP da linha P${index + 1}`}
                    />
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setLinhasPalete((prev) => prev.filter((_, i) => i !== index))}
                      className="mov-icon-btn"
                      title="Remover"
                      aria-label={`Remover a linha de paletes P${index + 1}`}
                    >
                      <Icon icon="tabler:trash" width={14} />
                    </button>
                  </div>
                </div>

                {nota && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="mov-chip" data-excedido={excedeu}>
                      <Icon icon={excedeu ? "tabler:alert-triangle" : "tabler:stack-2"} width={12} aria-hidden="true" />
                      Em aberto: {fmt(nota.saldo)} CHEP
                    </span>
                    {nota.divergencia && (
                      <span className="text-[10px] font-mono text-amber-400">⚠ {nota.divergencia}</span>
                    )}
                  </div>
                )}

                {excedeu && (
                  <p className="mov-aviso" role="alert">
                    <Icon icon="tabler:alert-triangle" width={14} className="shrink-0" />
                    Excede o CHEP em aberto desta NF em {fmt(qtd - (nota?.saldo ?? 0))} paletes.
                  </p>
                )}
              </div>
            );
          })}

          {notasPalete.length === 0 ? (
            <p className="text-xs text-brand-label">Nenhuma NF de palete com CHEP em aberto.</p>
          ) : (
            <button
              type="button"
              onClick={adicionarLinhaPalete}
              disabled={todasNotasPaleteUsadas}
              className="btn-action flex items-center gap-1.5 w-fit rounded-lg px-1 py-1 disabled:opacity-40 disabled:pointer-events-none"
              title={todasNotasPaleteUsadas ? "Todas as NFs de palete em aberto já estão nesta saída." : undefined}
            >
              <Icon icon="tabler:plus" width={13} aria-hidden="true" />
              Adicionar paletes CHEP
            </button>
          )}
        </div>

        {erro && (
          <p className="mov-aviso" role="alert">
            <Icon icon="tabler:alert-triangle" width={14} className="shrink-0" />
            {erro}
          </p>
        )}

        <div className="flex items-center gap-3">
          <button type="submit" disabled={salvando} className="btn-primary">
            {salvando ? "Registrando..." : "Registrar saída"}
          </button>
          <button type="button" onClick={onFechar} className="btn-secondary">Limpar</button>
        </div>
      </form>

      <Manifesto
        tipo="saida"
        documento={ofSaida.trim() || null}
        observacao={observacao.trim() || null}
        itens={itensManifesto}
        paletes={paletesManifesto}
        total={totalPaletes}
        unidade="paletes"
        valorTotal={valorTotal}
        aviso={algumaExcede ? "Alguma linha excede o saldo da nota." : null}
      />
    </div>
  );
}
