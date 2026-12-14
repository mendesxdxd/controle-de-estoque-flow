"use client";

import { useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { OrdemFrete, PaleteTipo, Produto } from "@/types";
import { criarEntradaOF } from "@/app/(auth)/ordens-frete/actions";
import { descreverDivergencia, sugerirNfPalete } from "@/lib/paletes";
import { acharDuplicata, normalizarNf, type NotaLancada } from "@/lib/duplicatas";
import { formatarMoeda } from "@/lib/utils";
import { Aviso, Escolha, Secao } from "./CamposMov";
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
  const repetida = acharDuplicata(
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
          codigo: produto?.codigo,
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

  const umaLinhaSo = itens.length === 1;

  return (
    <div className="es-layout">
      <form onSubmit={handleSubmit} className="es-form">
        <Secao numero="01" titulo="Carga">
          <div className="es-dois">
            <div>
              <label htmlFor="entrada-of" className="es-rotulo">Número da OF</label>
              <input
                id="entrada-of"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={numeroOF}
                onChange={(e) => setNumeroOF(e.target.value)}
                className="es-input es-num"
                aria-invalid={repetida?.campo === "of"}
              />
            </div>
            <div>
              <span className="es-rotulo">Transportadora <small>(opcional)</small></span>
              <Escolha
                rotulo="Transportadora"
                opcoes={["MA TRANSP", "OUTRAS"] as const}
                valor={transportadora}
                onEscolher={(t) => setTransportadora(transportadora === t ? "" : t)}
              />
            </div>
          </div>
          {repetida?.campo === "of" && <Aviso tom="erro">{repetida.mensagem}</Aviso>}
        </Secao>

        <Secao numero="02" titulo="Produtos" dica="Quantidade em caixas">
          {/* Os titulos aparecem uma vez so; no celular cada linha vira cartao. */}
          <div className="es-cab es-grade-entrada" aria-hidden="true">
            <span className="es-rotulo">Produto</span>
            <span className="es-rotulo">NF produto{notaObrigatoria ? " *" : ""}</span>
            <span className="es-rotulo">Caixas</span>
            <span className="es-rotulo">R$ / caixa</span>
            <span />
          </div>

          {itens.map((item, index) => {
            const qtdEmCaixas = calcularQtdCaixas(item);
            const palDaLinha = paletesDaLinha(item);
            const valor = parseFloat(item.valor);
            const codigo = produtos.find((p) => p.id === item.produto_id)?.codigo;
            const nfRepetida =
              repetida?.campo === "produto" && !!item.numero.trim() && normalizarNf(item.numero) === repetida.nf;

            return (
              <div key={item.uid} className="es-linha es-grade-entrada">
                <div className="es-inteira min-w-0">
                  <span className="es-rotulo">Produto{umaLinhaSo ? "" : ` ${index + 1}`}</span>
                  <select
                    value={item.produto_id}
                    onChange={(e) => atualizarItem(index, "produto_id", e.target.value)}
                    className="es-input"
                    aria-label={`Produto da linha ${index + 1}`}
                  >
                    <option value="">Selecione...</option>
                    {produtos.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nome}{p.unidade && p.unidade !== "cx" ? ` (${p.unidade})` : ""}
                        {p.codigo ? ` · ${p.codigo}` : ""}
                      </option>
                    ))}
                  </select>
                  {codigo && <span className="es-calculo es-codigo">cód. {codigo}</span>}
                </div>

                <div className="es-inteira min-w-0">
                  <span className="es-rotulo">NF do produto{notaObrigatoria ? " *" : ""}</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={item.numero}
                    onChange={(e) => atualizarItem(index, "numero", e.target.value)}
                    className="es-input es-num"
                    aria-invalid={nfRepetida}
                    aria-label={`NF do produto da linha ${index + 1}`}
                  />
                </div>

                <div className="min-w-0">
                  <span className="es-rotulo">Caixas</span>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={item.quantidade}
                    onChange={(e) => atualizarItem(index, "quantidade", e.target.value)}
                    className="es-input es-num"
                    aria-label={`Quantidade de caixas da linha ${index + 1}`}
                  />
                  {palDaLinha > 0 && <span className="es-calculo">≈ {palDaLinha} pal</span>}
                </div>

                <div className="min-w-0">
                  <span className="es-rotulo">R$ / caixa</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={item.valor}
                    onChange={(e) => atualizarItem(index, "valor", e.target.value)}
                    className="es-input es-num"
                    aria-label={`Valor unitário por caixa da linha ${index + 1}`}
                  />
                  {qtdEmCaixas > 0 && valor > 0 && (
                    <span className="es-calculo">= {formatarMoeda(qtdEmCaixas * valor)}</span>
                  )}
                </div>

                <div className="es-acao">
                  {!umaLinhaSo && (
                    <button
                      type="button"
                      onClick={() => setItens((prev) => prev.filter((_, i) => i !== index))}
                      className="es-remover"
                      title="Remover"
                      aria-label={`Remover a linha ${index + 1}`}
                    >
                      <Icon icon="tabler:trash" width={17} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {repetida?.campo === "produto" && <Aviso tom="erro">{repetida.mensagem}</Aviso>}

          <button type="button" onClick={() => setItens((prev) => [...prev, novoItem()])} className="es-botao-texto">
            <Icon icon="tabler:plus" width={15} aria-hidden="true" />
            Adicionar item
          </button>
        </Secao>

        <Secao numero="03" titulo="Nota de palete" dica="Só o CHEP da nota gera saldo" palete>
          <div className="es-palete">
            <div className="min-w-0">
              <label htmlFor="palete-nf" className="es-rotulo">NF de palete</label>
              <input
                id="palete-nf"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={semNotaPalete ? "" : nfPalete}
                disabled={semNotaPalete}
                onChange={(e) => setNfPalete(e.target.value)}
                className="es-input es-num"
                aria-invalid={repetida?.campo === "palete"}
              />
              {sugestaoNf && !nfPalete.trim() && !semNotaPalete && (
                <button type="button" onClick={() => setNfPalete(sugestaoNf)} className="es-botao-texto font-mono">
                  usar {sugestaoNf}
                </button>
              )}
            </div>

            <div className="min-w-0">
              <label htmlFor="palete-chep" className="es-rotulo">CHEP na nota</label>
              <input
                id="palete-chep"
                type="number"
                min="0"
                step="1"
                value={semNotaPalete ? "0" : chepNota}
                disabled={semNotaPalete}
                onChange={(e) => setChepNota(e.target.value)}
                className="es-input es-num"
              />
            </div>

            <div className="min-w-0">
              <label htmlFor="palete-fisico" className="es-rotulo">Paletes no físico</label>
              <input
                id="palete-fisico"
                type="number"
                min="0"
                step="1"
                value={fisicoValor}
                onChange={(e) => setFisicoQtd(e.target.value)}
                className="es-input es-num"
              />
              {fisicoQtd === null && sugestaoFisico > 0 && <span className="es-calculo">soma dos produtos</span>}
              {/* Depois de editar, o campo para de acompanhar a soma; este botao
                  volta a acompanhar (inclusive se o operador apagou o valor). */}
              {fisicoQtd !== null && sugestaoFisico > 0 && fisicoQtd !== String(sugestaoFisico) && (
                <button type="button" onClick={() => setFisicoQtd(null)} className="es-botao-texto font-mono">
                  usar soma ({sugestaoFisico})
                </button>
              )}
            </div>

            <div className="min-w-0">
              <span className="es-rotulo">Tipo no físico</span>
              <Escolha
                rotulo="Tipo de palete no físico"
                opcoes={["PBR", "CHEP"] as const}
                valor={fisicoTipo}
                onEscolher={setFisicoTipo}
              />
            </div>
          </div>

          <label className="es-marcar">
            <input type="checkbox" checked={semNotaPalete} onChange={(e) => setSemNotaPalete(e.target.checked)} />
            Chegou sem nota de palete (registra só o físico, 0 CHEP)
          </label>

          {repetida?.campo === "palete" && <Aviso tom="erro">{repetida.mensagem}</Aviso>}
          {divergencia && (
            <Aviso tom="atencao">
              Nota diferente do físico: {divergencia}. A saída será dada só nos {chepNum} CHEP da nota.
            </Aviso>
          )}
        </Secao>

        <div className="es-rodape">
          {erro && erro !== repetida?.mensagem && <Aviso tom="erro">{erro}</Aviso>}
          <button type="submit" disabled={salvando || !!repetida} className="es-salvar">
            {salvando ? "Salvando..." : "Registrar entrada"}
          </button>
          <button type="button" onClick={onFechar} className="es-limpar">Limpar</button>
        </div>
      </form>

      <Manifesto
        tipo="entrada"
        documento={numeroOF.trim() || null}
        transportadora={transportadora || null}
        itens={itensManifesto}
        paletes={paletesManifesto}
        total={totalCaixas}
        valorTotal={totalValor}
      />
    </div>
  );
}
