"use client";

import { useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { OrdemFrete, PaleteTipo, Produto } from "@/types";
import { criarEntradaOF } from "@/app/(auth)/ordens-frete/actions";
import { descreverDivergencia, sugerirNfPalete } from "@/lib/paletes";
import { duplicataNaEntrada, type NotaLancada } from "@/lib/duplicatas";
import { inteiroNaoNegativo, montarEntrada, temNotaPalete, type PaleteEntrada } from "@/lib/entrada";
import Manifesto, { ManifestoItem, ManifestoPalete } from "./Manifesto";

type ItemForm = {
  // id estavel de UI: a key precisa acompanhar a linha, nao a posicao, senao
  // remover uma linha do meio faz o foco/estado do input vazar para a vizinha.
  uid: number;
  produto_id: string;
  numero: string;
  // Sempre em CAIXAS. Palete e lancado so na secao da nota de palete, para a
  // contagem nao aparecer em dois lugares.
  quantidade: string;
  // Valor unitario por CAIXA da carga (R$), informado na chegada.
  valor: string;
};

type Props = {
  produtos: Produto[];
  /** OFs ja lancadas: para avisar NF/OF repetida enquanto o usuario digita. */
  ofs: OrdemFrete[];
  notaObrigatoria: boolean;
  onFechar: () => void;
  onSucesso?: () => void;
};

let seqItem = 0;
function novoItem(): ItemForm {
  return { uid: seqItem++, produto_id: "", numero: "", quantidade: "", valor: "" };
}

export default function FormularioEntrada({ produtos, ofs, notaObrigatoria, onFechar, onSucesso }: Props) {
  const [numeroOF, setNumeroOF] = useState("");
  const [transportadora, setTransportadora] = useState<"MA TRANSP" | "OUTRAS" | "">("");
  const [itens, setItens] = useState<ItemForm[]>(() => [novoItem()]);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  // Trava sincrona contra duplo clique: o estado `salvando` so desabilita o
  // botao depois do proximo render, e dois cliques rapidos passariam antes.
  const enviandoRef = useRef(false);

  // Nota de palete: o CHEP escrito na NF e o que precisa de saida depois; o
  // fisico (o que o caminhao trouxe de verdade) fica so anotado.
  const [nfPalete, setNfPalete] = useState("");
  const [chepNota, setChepNota] = useState("");
  // null = acompanhar a soma dos paletes dos produtos ate o usuario digitar.
  const [fisicoQtd, setFisicoQtd] = useState<string | null>(null);
  const [fisicoTipo, setFisicoTipo] = useState<PaleteTipo>("PBR");
  // Chegou palete sem NF de palete: registra so o fisico, com 0 CHEP.
  const [semNotaPalete, setSemNotaPalete] = useState(false);

  function atualizarItem(index: number, campo: keyof ItemForm, valor: string) {
    setItens((prev) => prev.map((item, i) => (i === index ? { ...item, [campo]: valor } : item)));
  }

  function calcularQtdCaixas(item: ItemForm): number {
    return parseInt(item.quantidade) || 0;
  }

  /** Paletes fisicos que a linha ocupa (palete incompleto ainda e um palete). */
  function paletesDaLinha(item: ItemForm): number {
    const produto = produtos.find((p) => p.id === item.produto_id);
    if (!produto?.caixas_por_palete) return 0;
    return Math.ceil(calcularQtdCaixas(item) / produto.caixas_por_palete);
  }

  const sugestaoFisico = itens.reduce((soma, item) => soma + paletesDaLinha(item), 0);
  const fisicoValor = fisicoQtd ?? (sugestaoFisico > 0 ? String(sugestaoFisico) : "");
  const dadosPalete: PaleteEntrada = {
    nf: nfPalete,
    chep: chepNota,
    fisico: fisicoValor,
    fisicoEditado: fisicoQtd !== null,
    tipo: fisicoTipo,
    semNota: semNotaPalete,
  };
  const temPalete = temNotaPalete(dadosPalete);
  const sugestaoNf = sugerirNfPalete(itens.find((i) => i.numero.trim())?.numero);

  const chepNum = semNotaPalete ? 0 : inteiroNaoNegativo(chepNota);
  const fisicoNum = inteiroNaoNegativo(fisicoValor);
  const divergencia =
    temPalete && !semNotaPalete && chepNum !== null
      ? descreverDivergencia({ chepNota: chepNum, fisicoQuantidade: fisicoNum, fisicoTipo })
      : null;

  const lancadas = useMemo<NotaLancada[]>(
    () =>
      ofs.flatMap((of) =>
        (of.notas ?? []).map((n) => ({ numero: n.numero, tipo: n.tipo, ofNumero: of.numero, createdAt: n.created_at }))
      ),
    [ofs]
  );
  // Compara o que ja foi digitado, mesmo com o resto do formulario incompleto.
  const repetida = duplicataNaEntrada(
    numeroOF,
    [
      ...itens
        .filter((i) => i.produto_id || i.numero.trim())
        .map((i) => ({ tipo: "produto" as const, numero: i.numero })),
      ...(temPalete && (semNotaPalete || nfPalete.trim())
        ? [{ tipo: "palete" as const, numero: semNotaPalete ? null : nfPalete }]
        : []),
    ],
    lancadas
  );

  async function handleSubmit(e: React.SyntheticEvent) {
    e.preventDefault();
    if (enviandoRef.current) return;
    setErro("");

    const resultado = montarEntrada(numeroOF, itens, dadosPalete, notaObrigatoria);
    if ("erro" in resultado) {
      setErro(resultado.erro);
      return;
    }
    const { notas } = resultado;
    // O aviso ja esta na tela; o servidor confere de novo de qualquer forma.
    if (repetida) return;

    enviandoRef.current = true;
    setSalvando(true);
    try {
      const resultado = await criarEntradaOF({
        numero: numeroOF.trim(),
        observacao: null,
        transportadora: transportadora || null,
        notas,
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

  const itensManifesto: ManifestoItem[] = useMemo(
    () =>
      itens.map((item) => {
        const produto = produtos.find((p) => p.id === item.produto_id);
        const pal = paletesDaLinha(item);
        return {
          produto: produto?.nome ?? null,
          nfProduto: item.numero.trim() || null,
          quantidade: calcularQtdCaixas(item),
          detalhe: pal > 0 ? `≈ ${pal} pal` : null,
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [itens, produtos]
  );

  const paletesManifesto: ManifestoPalete[] = temPalete
    ? [{
        nf: semNotaPalete ? null : nfPalete.trim() || null,
        chep: chepNum ?? 0,
        detalhe:
          (semNotaPalete ? "sem nota de palete · " : "") +
          (fisicoNum !== null ? `físico: ${fisicoNum} ${fisicoTipo}` : ""),
        aviso: divergencia,
      }]
    : [];

  // So conta linha com produto escolhido: a linha em branco ja nasce com
  // quantidade 1 e inflaria o total antes de o usuario preencher qualquer coisa.
  const totalCaixas = itensManifesto
    .filter((item) => item.produto)
    .reduce((soma, item) => soma + item.quantidade, 0);

  const totalValor = itens
    .filter((item) => item.produto_id && parseFloat(item.valor) > 0)
    .reduce((soma, item) => soma + calcularQtdCaixas(item) * parseFloat(item.valor), 0);

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_280px]">
      <form onSubmit={handleSubmit} className="mov-form flex flex-col gap-5 min-w-0">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-5 max-w-2xl">
          <div className="rom-campo">
            <label htmlFor="entrada-of" className="rom-label">Numero da OF</label>
            <input
              id="entrada-of"
              type="text"
              value={numeroOF}
              onChange={(e) => setNumeroOF(e.target.value)}
              className="rom-input"
              placeholder="6100181424"
            />
          </div>
          <div className="rom-campo">
            <label className="rom-label">
              Transportadora <span className="normal-case tracking-normal font-normal">(opcional)</span>
            </label>
            <div className="flex items-center gap-5 py-1.5" role="group" aria-label="Transportadora">
              {(["MA TRANSP", "OUTRAS"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={transportadora === t}
                  onClick={() => setTransportadora(transportadora === t ? "" : t)}
                  className="rom-radio"
                >
                  <span className="rom-radio-marca" aria-hidden="true" />
                  {t}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Produtos / Notas */}
        <div className="flex flex-col gap-2.5">
          <label className="rom-label">Produtos / Notas</label>

          {/* Cabecalho das colunas (some quando a linha empilha) */}
          <div className="mov-grid mov-grid-head rom-cabecalho">
            <span className="mov-col-label">Item</span>
            <span className="mov-col-label">Produto</span>
            <span className="mov-col-label">NF prod.{notaObrigatoria ? " *" : ""}</span>
            <span className="mov-col-label text-right">Caixas</span>
            <span className="mov-col-label text-right">Valor (R$/cx)</span>
            <span className="sr-only">Ações</span>
          </div>

          {itens.map((item, index) => {
            const qtdEmCaixas = calcularQtdCaixas(item);
            const palDaLinha = paletesDaLinha(item);

            return (
              <div key={item.uid} className="rom-linha mov-grid">
                <div className="flex items-center gap-2">
                  <span className="mov-col-label mov-label-linha">Item</span>
                  <span className="rom-num">{String(index + 1).padStart(2, "0")}</span>
                </div>

                <div className="flex flex-col gap-1 min-w-0">
                  <span className="mov-col-label mov-label-linha">Produto</span>
                  <select
                    value={item.produto_id}
                    onChange={(e) => atualizarItem(index, "produto_id", e.target.value)}
                    className="rom-input rom-texto"
                    aria-label={`Produto da linha ${index + 1}`}
                  >
                    <option value="">Selecione...</option>
                    {produtos.map((p) => (
                      <option key={p.id} value={p.id}>{p.nome} ({p.unidade})</option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1 min-w-0">
                  <span className="mov-col-label mov-label-linha">NF produto</span>
                  <input
                    type="text"
                    value={item.numero}
                    onChange={(e) => atualizarItem(index, "numero", e.target.value)}
                    className="rom-input"
                    placeholder="12345"
                    aria-label={`NF do produto da linha ${index + 1}`}
                  />
                </div>

                <div className="flex flex-col gap-1 min-w-0">
                  <span className="mov-col-label mov-label-linha">Caixas</span>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={item.quantidade}
                    onChange={(e) => atualizarItem(index, "quantidade", e.target.value)}
                    className="rom-input text-right"
                    aria-label={`Quantidade de caixas da linha ${index + 1}`}
                  />
                  {palDaLinha > 0 && (
                    <span className="text-[10px] font-mono text-brand-muted text-right">≈ {palDaLinha} pal</span>
                  )}
                </div>

                <div className="flex flex-col gap-1 min-w-0">
                  <span className="mov-col-label mov-label-linha">Valor (R$/cx)</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={item.valor}
                    onChange={(e) => atualizarItem(index, "valor", e.target.value)}
                    className="rom-input text-right"
                    placeholder="0,00"
                    aria-label={`Valor unitário por caixa da linha ${index + 1}`}
                  />
                  {qtdEmCaixas > 0 && parseFloat(item.valor) > 0 && (
                    <span className="text-[10px] font-mono text-brand-primary text-right">
                      = {(qtdEmCaixas * parseFloat(item.valor)).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                    </span>
                  )}
                </div>

                <div className="flex justify-end">
                  {itens.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setItens((prev) => prev.filter((_, i) => i !== index))}
                      className="mov-icon-btn"
                      title="Remover"
                      aria-label={`Remover a linha ${index + 1}`}
                    >
                      <Icon icon="tabler:trash" width={14} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => setItens((prev) => [...prev, novoItem()])}
            className="btn-action flex items-center gap-1.5 w-fit rounded-lg px-1 py-1"
          >
            <Icon icon="tabler:plus" width={13} aria-hidden="true" />
            Adicionar item
          </button>
        </div>

        {/* Nota de palete */}
        <div className="flex flex-col gap-2.5">
          <label className="rom-label">
            Nota de palete{" "}
            <span className="normal-case tracking-normal font-normal">
              (só o CHEP da nota precisa de saída; o físico fica anotado)
            </span>
          </label>

          <div className="rom-linha grid grid-cols-1 sm:grid-cols-4 gap-x-6 gap-y-4">
            <div className="rom-campo">
              <label htmlFor="palete-nf" className="rom-label">NF palete</label>
              <input
                id="palete-nf"
                type="text"
                value={semNotaPalete ? "" : nfPalete}
                disabled={semNotaPalete}
                onChange={(e) => setNfPalete(e.target.value)}
                className="rom-input disabled:opacity-40"
              />
              {sugestaoNf && !nfPalete.trim() && !semNotaPalete && (
                <button
                  type="button"
                  onClick={() => setNfPalete(sugestaoNf)}
                  className="btn-action w-fit text-[11px] font-mono"
                >
                  usar {sugestaoNf}
                </button>
              )}
            </div>

            <div className="rom-campo">
              <label htmlFor="palete-chep" className="rom-label">CHEP na nota</label>
              <input
                id="palete-chep"
                type="number"
                min="0"
                step="1"
                value={semNotaPalete ? "0" : chepNota}
                disabled={semNotaPalete}
                onChange={(e) => setChepNota(e.target.value)}
                className="rom-input text-right disabled:opacity-40"
              />
            </div>

            <div className="rom-campo">
              <label htmlFor="palete-fisico" className="rom-label">Paletes no físico</label>
              <input
                id="palete-fisico"
                type="number"
                min="0"
                step="1"
                value={fisicoValor}
                onChange={(e) => setFisicoQtd(e.target.value)}
                className="rom-input text-right"
              />
              {fisicoQtd === null && sugestaoFisico > 0 && (
                <span className="text-[10px] font-mono text-brand-primary text-right">
                  soma dos produtos
                </span>
              )}
              {/* Depois de editar, o campo para de acompanhar a soma; este botao
                  volta a acompanhar (inclusive se o operador apagou o valor). */}
              {fisicoQtd !== null && sugestaoFisico > 0 && fisicoQtd !== String(sugestaoFisico) && (
                <button
                  type="button"
                  onClick={() => setFisicoQtd(null)}
                  className="btn-action w-fit self-end text-[11px] font-mono"
                >
                  usar soma ({sugestaoFisico})
                </button>
              )}
            </div>

            <div className="rom-campo">
              <span className="rom-label">Tipo no físico</span>
              <div className="flex items-center gap-4 py-1.5" role="group" aria-label="Tipo de palete no físico">
                {(["PBR", "CHEP"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={fisicoTipo === t}
                    onClick={() => setFisicoTipo(t)}
                    className="rom-radio"
                  >
                    <span className="rom-radio-marca" aria-hidden="true" />
                    {t}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-brand-light w-fit">
            <input
              type="checkbox"
              checked={semNotaPalete}
              onChange={(e) => setSemNotaPalete(e.target.checked)}
            />
            Chegou sem nota de palete (registra só o físico, 0 CHEP)
          </label>

          {divergencia && (
            <p className="mov-aviso" role="status">
              <Icon icon="tabler:alert-triangle" width={14} className="shrink-0" />
              Nota diferente do físico: {divergencia}. A saída será dada só nos {chepNum} CHEP da nota.
            </p>
          )}
        </div>

        {repetida && (
          <p className="mov-aviso" role="alert">
            <Icon icon="tabler:copy-off" width={14} className="shrink-0" />
            {repetida}
          </p>
        )}

        {erro && erro !== repetida && (
          <p className="mov-aviso" role="alert">
            <Icon icon="tabler:alert-triangle" width={14} className="shrink-0" />
            {erro}
          </p>
        )}

        <div className="flex items-center gap-3">
          <button type="submit" disabled={salvando} className="btn-primary">
            {salvando ? "Salvando..." : "Registrar entrada"}
          </button>
          <button type="button" onClick={onFechar} className="btn-secondary">Limpar</button>
        </div>
      </form>

      <Manifesto
        tipo="entrada"
        documento={numeroOF.trim() || null}
        transportadora={transportadora || null}
        itens={itensManifesto}
        paletes={paletesManifesto}
        total={totalCaixas}
        unidade="caixas"
        valorTotal={totalValor}
      />
    </div>
  );
}
