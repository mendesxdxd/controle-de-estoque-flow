"use client";

import { useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import { PaleteTipo, Produto } from "@/types";
import { criarEntradaOF } from "@/app/(auth)/ordens-frete/actions";
import { descreverDivergencia, sugerirNfPalete } from "@/lib/paletes";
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
  notaObrigatoria: boolean;
  onFechar: () => void;
  onSucesso?: () => void;
};

let seqItem = 0;
function novoItem(): ItemForm {
  return { uid: seqItem++, produto_id: "", numero: "", quantidade: "", valor: "" };
}

/** Linha que o usuario nem comecou a preencher. */
function itemVazio(item: ItemForm): boolean {
  return !item.produto_id && !item.numero.trim() && !item.quantidade.trim() && !item.valor.trim();
}

function inteiroNaoNegativo(valor: string): number | null {
  if (!/^\d+$/.test(valor.trim())) return null;
  return Number(valor.trim());
}

export default function FormularioEntrada({ produtos, onFechar, onSucesso }: Props) {
  const [numeroOF, setNumeroOF] = useState("");
  const [transportadora, setTransportadora] = useState<"MA TRANSP" | "OUTRAS" | "">("");
  const [itens, setItens] = useState<ItemForm[]>(() => [novoItem()]);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);

  // Nota de palete: o CHEP escrito na NF e o que precisa de saida depois; o
  // fisico (o que o caminhao trouxe de verdade) fica so anotado.
  const [nfPalete, setNfPalete] = useState("");
  const [chepNota, setChepNota] = useState("");
  // null = acompanhar a soma dos paletes dos produtos ate o usuario digitar.
  const [fisicoQtd, setFisicoQtd] = useState<string | null>(null);
  const [fisicoTipo, setFisicoTipo] = useState<PaleteTipo>("PBR");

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
  const temPalete = !!(nfPalete.trim() || chepNota.trim());
  const sugestaoNf = sugerirNfPalete(itens.find((i) => i.numero.trim())?.numero);

  const chepNum = inteiroNaoNegativo(chepNota);
  const fisicoNum = inteiroNaoNegativo(fisicoValor);
  const divergencia =
    temPalete && chepNum !== null
      ? descreverDivergencia({ chepNota: chepNum, fisicoQuantidade: fisicoNum, fisicoTipo })
      : null;

  async function handleSubmit(e: React.SyntheticEvent) {
    e.preventDefault();
    setErro("");

    if (!numeroOF.trim()) {
      setErro("Numero da OF e obrigatorio.");
      return;
    }

    // Com nota de palete a entrada pode ser so de paletes (vieram vazios): a
    // linha de produto que ninguem tocou nao conta.
    const itensValidos = temPalete ? itens.filter((i) => !itemVazio(i)) : itens;

    if (itensValidos.length === 0 && !temPalete) {
      setErro("Adicione um produto ou uma nota de palete.");
      return;
    }

    for (const item of itensValidos) {
      if (!item.produto_id) {
        setErro("Selecione o produto em todas as linhas.");
        return;
      }
      if (!parseInt(item.quantidade) || parseInt(item.quantidade) <= 0) {
        setErro("A quantidade de caixas de cada produto deve ser maior que zero.");
        return;
      }
      if (!(parseFloat(item.valor) > 0)) {
        setErro("Informe o valor unitário (R$/caixa) de cada produto.");
        return;
      }
    }

    if (temPalete) {
      if (!nfPalete.trim()) {
        setErro("Informe o número da NF de palete.");
        return;
      }
      if (chepNum === null) {
        setErro("Informe quantos paletes CHEP estão escritos na NF de palete (pode ser 0).");
        return;
      }
      if (fisicoValor.trim() && fisicoNum === null) {
        setErro("A quantidade de paletes que chegou no físico deve ser um número inteiro.");
        return;
      }
    }

    type NotaPayload = {
      tipo: "produto" | "palete";
      numero: string | null;
      nf_palete: string | null;
      produto_id: string | null;
      quantidade_inicial: number;
      valor_unitario: number;
      fisico_quantidade?: number | null;
      fisico_tipo?: PaleteTipo | null;
      observacao: string | null;
    };

    const nfPaleteLimpa = nfPalete.trim() || null;

    const notas: NotaPayload[] = itensValidos.map((item) => ({
      tipo: "produto",
      numero: item.numero.trim() || null,
      // Continua anotada no produto para as telas e buscas que ja mostram
      // "NF pal" ao lado de cada produto.
      nf_palete: nfPaleteLimpa,
      produto_id: item.produto_id,
      quantidade_inicial: calcularQtdCaixas(item),
      valor_unitario: parseFloat(item.valor) || 0,
      observacao: null,
    }));

    if (temPalete && chepNum !== null) {
      notas.push({
        tipo: "palete",
        numero: nfPaleteLimpa,
        nf_palete: null,
        produto_id: null,
        quantidade_inicial: chepNum,
        valor_unitario: 0,
        fisico_quantidade: fisicoNum,
        fisico_tipo: fisicoNum !== null ? fisicoTipo : null,
        observacao: null,
      });
    }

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
        nf: nfPalete.trim() || null,
        chep: chepNum ?? 0,
        detalhe: fisicoNum !== null ? `físico: ${fisicoNum} ${fisicoTipo}` : null,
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
            <span className="mov-col-label">NF prod.</span>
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
                value={nfPalete}
                onChange={(e) => setNfPalete(e.target.value)}
                className="rom-input"
              />
              {sugestaoNf && !nfPalete.trim() && (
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
                value={chepNota}
                onChange={(e) => setChepNota(e.target.value)}
                className="rom-input text-right"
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

          {divergencia && (
            <p className="mov-aviso" role="status">
              <Icon icon="tabler:alert-triangle" width={14} className="shrink-0" />
              Nota diferente do físico: {divergencia}. A saída será dada só nos {chepNum} CHEP da nota.
            </p>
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
