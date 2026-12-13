"use client";

import { useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { OrdemFrete, NotaSaldo } from "@/types";
import { caixasDe, paletesOuCaixas } from "@/lib/estoque";
import { registrarSaidaMultiNota } from "@/app/(auth)/ordens-frete/actions";
import Manifesto, { ManifestoItem, ManifestoPalete } from "./Manifesto";
import { formatarNumero as fmt, formatarMoeda as fmtMoeda } from "@/lib/utils";
import { descreverDivergencia } from "@/lib/paletes";
import { Aviso, Secao } from "./CamposMov";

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
    <div className="es-layout">
      <form onSubmit={handleSubmit} className="es-form">
        <Secao numero="01" titulo="Carga">
          <div className="es-dois">
            <div>
              <label htmlFor="saida-of" className="es-rotulo">OF de saída</label>
              <input
                id="saida-of"
                type="text"
                autoComplete="off"
                value={ofSaida}
                onChange={(e) => setOfSaida(e.target.value)}
                className="es-input es-num"
              />
            </div>
            <div>
              <label htmlFor="saida-obs" className="es-rotulo">
                Observação <small>(opcional, ex.: placa do caminhão)</small>
              </label>
              <input
                id="saida-obs"
                type="text"
                value={observacao}
                onChange={(e) => setObservacao(e.target.value)}
                className="es-input"
              />
            </div>
          </div>
        </Secao>

        <Secao numero="02" titulo="Produtos" dica="Quantidade em paletes">
          <div className="es-cab es-grade-saida" aria-hidden="true">
            <span className="es-rotulo">Produto</span>
            <span className="es-rotulo">Nota de origem</span>
            <span className="es-rotulo">Paletes</span>
            <span />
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
              <div key={linha.uid} className="es-linha es-grade-saida">
                <div className="es-inteira min-w-0">
                  <span className="es-rotulo">Produto{linhas.length > 1 ? ` ${index + 1}` : ""}</span>
                  <select
                    value={linha.produtoId}
                    onChange={(e) => atualizarLinha(index, "produtoId", e.target.value)}
                    className="es-input"
                    aria-label={`Produto da linha ${index + 1}`}
                  >
                    <option value="">Selecione...</option>
                    {produtos.map((p) => (
                      <option key={p.id} value={p.id}>{p.nome}</option>
                    ))}
                  </select>
                </div>

                <div className="es-inteira min-w-0">
                  <span className="es-rotulo">Nota de origem</span>
                  <select
                    value={linha.notaId}
                    onChange={(e) => atualizarLinha(index, "notaId", e.target.value)}
                    disabled={!linha.produtoId}
                    className="es-input"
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

                <div className="es-inteira min-w-0">
                  <span className="es-rotulo">Paletes</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={linha.quantidade}
                    onChange={(e) => atualizarLinha(index, "quantidade", e.target.value)}
                    className="es-input es-num"
                    aria-invalid={excedeu}
                    aria-label={`Quantidade da linha ${index + 1}`}
                  />
                </div>

                <div className="es-acao">
                  {linhas.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setLinhas((prev) => prev.filter((_, i) => i !== index))}
                      className="es-remover"
                      title="Remover"
                      aria-label={`Remover a linha ${index + 1}`}
                    >
                      <Icon icon="tabler:trash" width={17} aria-hidden="true" />
                    </button>
                  )}
                </div>

                {/* A lista fechada corta o texto: os dados da nota escolhida
                    aparecem inteiros aqui. */}
                {nota && (
                  <div className="es-meta">
                    <span className="es-etiqueta" data-tom={excedeu ? "erro" : undefined}>
                      Disponível: {fmt(saldo)} paletes
                    </span>
                    <span className="font-mono">
                      OF {nota.ofNumero}
                      {nota.nfProduto ? ` · NF ${nota.nfProduto}` : ""}
                      {nota.nfPalete ? ` · NF pal ${nota.nfPalete}` : ""}
                      {nota.valorUnitario > 0 ? ` · ${fmtMoeda(nota.valorUnitario)}/cx` : ""}
                    </span>
                    {nota.cxp && qtd > 0 && (
                      <span className="es-calculo">= {fmt(caixasDe(qtd, nota.cxp))} caixas</span>
                    )}
                    {nota.valorUnitario > 0 && qtd > 0 && (
                      <span className="es-calculo">= {fmtMoeda(caixasDe(qtd, nota.cxp) * nota.valorUnitario)}</span>
                    )}
                  </div>
                )}

                {excedeu && (
                  <div className="es-meta">
                    <Aviso tom="erro">Excede o saldo desta nota em {fmt(qtd - saldo)} paletes.</Aviso>
                  </div>
                )}
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => setLinhas((prev) => [...prev, novaLinha()])}
            disabled={todasNotasUsadas}
            className="es-botao-texto"
            title={todasNotasUsadas ? "Todas as notas com saldo já estão nesta saída." : undefined}
          >
            <Icon icon="tabler:plus" width={15} aria-hidden="true" />
            Adicionar produto
          </button>
        </Secao>

        {/* Paletes CHEP: so o CHEP escrito na NF de palete precisa de saida. */}
        <Secao numero="03" titulo="Paletes CHEP" dica="PBR não precisa de saída" palete>
          {linhasPalete.length > 0 && (
            <div className="es-cab es-grade-saida" aria-hidden="true">
              <span className="es-rotulo es-larga">NF de palete</span>
              <span className="es-rotulo">CHEP</span>
              <span />
            </div>
          )}

          {linhasPalete.map((linha, index) => {
            const nota = notaPaletePorId.get(linha.notaId) ?? null;
            const excedeu = excedeuPalete(linha);
            const qtd = Number(linha.quantidade) || 0;

            return (
              <div key={linha.uid} className="es-linha es-grade-saida">
                <div className="es-inteira es-larga min-w-0">
                  <span className="es-rotulo">NF de palete</span>
                  <select
                    value={linha.notaId}
                    onChange={(e) => atualizarLinhaPalete(index, "notaId", e.target.value)}
                    className="es-input"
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

                <div className="es-inteira min-w-0">
                  <span className="es-rotulo">CHEP</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={linha.quantidade}
                    onChange={(e) => atualizarLinhaPalete(index, "quantidade", e.target.value)}
                    className="es-input es-num"
                    aria-invalid={excedeu}
                    aria-label={`Quantidade de paletes CHEP da linha P${index + 1}`}
                  />
                </div>

                <div className="es-acao">
                  <button
                    type="button"
                    onClick={() => setLinhasPalete((prev) => prev.filter((_, i) => i !== index))}
                    className="es-remover"
                    title="Remover"
                    aria-label={`Remover a linha de paletes P${index + 1}`}
                  >
                    <Icon icon="tabler:trash" width={17} aria-hidden="true" />
                  </button>
                </div>

                {nota && (
                  <div className="es-meta">
                    <span className="es-etiqueta" data-tom={excedeu ? "erro" : "chep"}>
                      Em aberto: {fmt(nota.saldo)} CHEP
                    </span>
                    {nota.divergencia && <span className="font-mono text-amber-300">{nota.divergencia}</span>}
                  </div>
                )}

                {excedeu && (
                  <div className="es-meta">
                    <Aviso tom="erro">
                      Excede o CHEP em aberto desta NF em {fmt(qtd - (nota?.saldo ?? 0))} paletes.
                    </Aviso>
                  </div>
                )}
              </div>
            );
          })}

          {notasPalete.length === 0 ? (
            <p className="es-dica">Nenhuma NF de palete com CHEP em aberto.</p>
          ) : (
            <button
              type="button"
              onClick={adicionarLinhaPalete}
              disabled={todasNotasPaleteUsadas}
              className="es-botao-texto"
              title={todasNotasPaleteUsadas ? "Todas as NFs de palete em aberto já estão nesta saída." : undefined}
            >
              <Icon icon="tabler:plus" width={15} aria-hidden="true" />
              Adicionar paletes CHEP
            </button>
          )}
        </Secao>

        <div className="es-rodape">
          {erro && <Aviso tom="erro">{erro}</Aviso>}
          <button type="submit" disabled={salvando} className="es-salvar">
            {salvando ? "Registrando..." : "Registrar saída"}
          </button>
          <button type="button" onClick={onFechar} className="es-limpar">Limpar</button>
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
