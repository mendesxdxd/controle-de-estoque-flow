"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { OrdemFrete, NotaSaldo, Nota } from "@/types";
import { paletesDe } from "@/lib/estoque";
import { juntarNotas, type NotaJunta } from "@/lib/notasJuntas";
import { editarValorNota } from "./actions";
import { descreverDivergencia } from "@/lib/paletes";
import { formatarNumero as fmt, formatarMoeda as fmtMoeda } from "@/lib/utils";

type Props = {
  ofsIniciais: OrdemFrete[];
  saldos: NotaSaldo[];
  podeEditar?: boolean;
};

type NotaEnriquecida = {
  nota: NotaJunta;
  ofId: string;
  ofNumero: string;
  ofCreatedAt: string;
  cxp: number | null;
  inicialCx: number;
  saldoCx: number;
  valorUnitario: number;
  valorSaldo: number;
};

type Grupo = {
  key: string;
  nome: string;
  unidade: string;
  cxp: number | null;
  notas: NotaEnriquecida[];
  saldoCxTotal: number;
  valorSaldoTotal: number;
  /** Total recebido nas notas visiveis: e o numero que importa na aba "Usadas",
   *  onde o saldo e sempre zero. */
  recebidoCxTotal: number;
};

type Aba = "saldo" | "usadas" | "todos";



/**
 * Tela de consulta: saldo disponivel por produto e por OF.
 * Saida fica em Estoque e correcoes de lancamento em Conferencia.
 * Admin pode ajustar o valor unitario (R$/cx) de cada nota aqui.
 */
export default function OrdensFrete({ ofsIniciais, saldos, podeEditar = false }: Props) {
  const router = useRouter();
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<Aba>("saldo");
  const [gruposAbertos, setGruposAbertos] = useState<Set<string>>(new Set());
  const [editando, setEditando] = useState<string | null>(null);
  const [valorInput, setValorInput] = useState("");
  const [salvandoValor, setSalvandoValor] = useState(false);
  const [erroValor, setErroValor] = useState("");

  function abrirEdicao(notaId: string, valorAtual: number) {
    setEditando(notaId);
    setValorInput(valorAtual > 0 ? String(valorAtual) : "");
    setErroValor("");
  }

  async function salvarValor(notaIds: string[]) {
    const valor = parseFloat(valorInput);
    if (!(valor >= 0)) {
      setErroValor("Informe um valor válido.");
      return;
    }
    setSalvandoValor(true);
    setErroValor("");
    const resultado = await editarValorNota({ nota_ids: notaIds, valor_unitario: valor });
    setSalvandoValor(false);
    if (resultado?.erro) {
      setErroValor(resultado.erro);
      return;
    }
    setEditando(null);
    router.refresh();
  }

  const saldoPorNota = useMemo(() => {
    const m = new Map<string, NotaSaldo>();
    for (const s of saldos) m.set(s.nota_id, s);
    return m;
  }, [saldos]);

  const grupos = useMemo(() => {
    const map = new Map<string, Grupo>();
    for (const of of ofsIniciais) {
      for (const nota of juntarNotas(of.notas ?? [])) {
        // Aqui so notas de produto; as NFs de palete (CHEP) tem bloco proprio.
        if (nota.tipo !== "produto" || !nota.produto_id) continue;

        const cxp = nota.produtos?.caixas_por_palete ?? null;
        const inicialCx = nota.quantidade_inicial;
        const saldoCx = nota.ids.reduce((soma, id) => {
          const s = saldoPorNota.get(id);
          return soma + (s ? Number(s.saldo) : Number(of.notas?.find((n) => n.id === id)?.quantidade_inicial ?? 0));
        }, 0);
        const valorUnitario = Number(nota.valor_unitario ?? 0);

        const key = nota.produto_id;
        const nome = nota.produtos?.nome ?? "Produto";
        const unidade = nota.produtos?.unidade ?? "cx";

        if (!map.has(key)) {
          map.set(key, {
            key,
            nome,
            unidade,
            cxp,
            notas: [],
            saldoCxTotal: 0,
            valorSaldoTotal: 0,
            recebidoCxTotal: 0,
          });
        }
        const grupo = map.get(key)!;
        const item: NotaEnriquecida = {
          nota,
          ofId: of.id,
          ofNumero: of.numero,
          ofCreatedAt: of.created_at,
          cxp,
          inicialCx,
          saldoCx,
          valorUnitario,
          valorSaldo: saldoCx * valorUnitario,
        };
        grupo.notas.push(item);
        grupo.saldoCxTotal += item.saldoCx;
        grupo.valorSaldoTotal += item.valorSaldo;
        grupo.recebidoCxTotal += item.inicialCx;
      }
    }
    const arr = [...map.values()];
    for (const g of arr) g.notas.sort((a, b) => (a.ofCreatedAt < b.ofCreatedAt ? 1 : -1));
    arr.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    return arr;
  }, [ofsIniciais, saldoPorNota]);

  const gruposFiltrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return grupos
      .map((g) => {
        // A aba decide quais notas aparecem dentro do produto: assim que uma
        // nota zera, ela sai da lista viva e passa a existir so em "Usadas".
        const notasDaAba =
          filtro === "saldo"
            ? g.notas.filter((n) => n.saldoCx > 0)
            : filtro === "usadas"
              ? g.notas.filter((n) => n.saldoCx <= 0)
              : g.notas;

        if (notasDaAba.length === 0) return null;

        // Buscar pelo nome do produto mantem as notas da aba inteiras; buscar
        // por OF/NF reduz a lista aquelas que casam.
        const notas =
          !termo || g.nome.toLowerCase().includes(termo)
            ? notasDaAba
            : notasDaAba.filter(
                (n) =>
                  n.ofNumero.toLowerCase().includes(termo) ||
                  (n.nota.numero ?? "").toLowerCase().includes(termo) ||
                  (n.nota.nf_palete ?? "").toLowerCase().includes(termo)
              );

        if (notas.length === 0) return null;

        // Os totais do cabecalho seguem o que esta visivel, senao a soma
        // contaria notas que a aba escondeu.
        return {
          ...g,
          notas,
          saldoCxTotal: notas.reduce((acc, n) => acc + n.saldoCx, 0),
          valorSaldoTotal: notas.reduce((acc, n) => acc + n.valorSaldo, 0),
          recebidoCxTotal: notas.reduce((acc, n) => acc + n.inicialCx, 0),
        };
      })
      .filter((g): g is Grupo => g !== null);
  }, [grupos, busca, filtro]);

  // NFs de palete: o saldo e o CHEP escrito na nota que ainda nao teve saida.
  const notasPalete = useMemo(() => {
    const arr: {
      nota: Nota;
      ofNumero: string;
      ofCreatedAt: string;
      inicial: number;
      saldo: number;
      divergencia: string | null;
    }[] = [];
    for (const of of ofsIniciais) {
      for (const nota of of.notas ?? []) {
        if (nota.tipo !== "palete") continue;
        const inicial = Number(nota.quantidade_inicial);
        const s = saldoPorNota.get(nota.id);
        arr.push({
          nota,
          ofNumero: of.numero,
          ofCreatedAt: of.created_at,
          inicial,
          saldo: s ? Number(s.saldo) : inicial,
          divergencia: descreverDivergencia({
            chepNota: inicial,
            fisicoQuantidade: nota.fisico_quantidade,
            fisicoTipo: nota.fisico_tipo,
          }),
        });
      }
    }
    return arr.sort((a, b) => (a.ofCreatedAt < b.ofCreatedAt ? 1 : -1));
  }, [ofsIniciais, saldoPorNota]);

  const notasPaleteFiltradas = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return notasPalete.filter((p) => {
      const daAba = filtro === "saldo" ? p.saldo > 0 : filtro === "usadas" ? p.saldo <= 0 : true;
      if (!daAba) return false;
      if (!termo) return true;
      return (
        "chep palete".includes(termo) ||
        p.ofNumero.toLowerCase().includes(termo) ||
        (p.nota.numero ?? "").toLowerCase().includes(termo)
      );
    });
  }, [notasPalete, busca, filtro]);

  // Historico ainda nao conferido fica fora: o CHEP dele e palpite do padrao.
  const chepEmAberto = notasPalete
    .filter((p) => !p.nota.conferir)
    .reduce((acc, p) => acc + Math.max(0, p.saldo), 0);

  // Estatisticas do topo, sempre sobre o conjunto inteiro (nao sobre o filtro).
  const totalCaixas = grupos.reduce((acc, g) => acc + g.saldoCxTotal, 0);
  const totalPaletes = grupos.reduce((acc, g) => acc + (paletesDe(g.saldoCxTotal, g.cxp) ?? 0), 0);
  const produtosComSaldo = grupos.filter((g) => g.saldoCxTotal > 0).length;
  const ofsAtivas = new Set(
    grupos.flatMap((g) => g.notas.filter((n) => n.saldoCx > 0).map((n) => n.ofId))
  ).size;

  function toggleGrupo(key: string) {
    setGruposAbertos((prev) => {
      const novo = new Set(prev);
      if (novo.has(key)) novo.delete(key);
      else novo.add(key);
      return novo;
    });
  }

  return (
    <div className="flex flex-col max-w-[960px]">
      <header className="mb-5">
        <h1 className="page-title">Saldo por produto</h1>
        <p className="page-subtitle">
          Caixas disponíveis por produto e por OF. Para dar entrada, use a tela de Estoque.
        </p>

        <div className="flex flex-wrap items-center mt-5">
          <div className="kpi">
            <span className="kpi-valor text-emerald-400">{fmt(totalCaixas)}</span>
            <span className="kpi-rotulo">Caixas disponíveis · {fmt(totalPaletes)} pal</span>
          </div>
          <div className="kpi">
            <span className="kpi-valor text-white">{produtosComSaldo}</span>
            <span className="kpi-rotulo">Produtos com saldo</span>
          </div>
          <div className="kpi">
            <span className="kpi-valor text-white">{ofsAtivas}</span>
            <span className="kpi-rotulo">OFs ativas</span>
          </div>
          <div className="kpi">
            <span className="kpi-valor text-sky-400">{fmt(chepEmAberto)}</span>
            <span className="kpi-rotulo">CHEP a dar saída</span>
          </div>
        </div>
      </header>

      <div className="flex flex-wrap gap-3 mb-3.5">
        <div className="relative flex-1 min-w-[220px]">
          <Icon icon="tabler:search" width={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-muted" />
          <input
            type="text"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            className="input-field w-full pl-10"
            placeholder="Buscar por produto, OF ou nº da NF..."
          />
        </div>

        <div className="seg" role="group" aria-label="Filtrar produtos">
          {([
            { valor: "saldo", rotulo: "Com saldo" },
            { valor: "usadas", rotulo: "Usadas" },
            { valor: "todos", rotulo: "Todos" },
          ] as const).map((op) => (
            <button
              key={op.valor}
              type="button"
              data-tipo="neutro"
              aria-pressed={filtro === op.valor}
              onClick={() => setFiltro(op.valor)}
              className="seg-btn normal-case tracking-normal text-[13px] font-medium"
            >
              {op.rotulo}
            </button>
          ))}
        </div>
      </div>

      {notasPaleteFiltradas.length > 0 && (
        <div className="saldo-lista mb-3.5">
          <div className="saldo-linha">
            <div className="saldo-cabecalho cursor-default">
              <span className="saldo-icone">
                <Icon icon="tabler:stack-2" width={19} className="text-sky-400" />
              </span>
              <span className="min-w-0">
                <span className="saldo-nome">Paletes CHEP</span>
                <span className="saldo-meta">
                  {notasPaleteFiltradas.length} NF{notasPaleteFiltradas.length === 1 ? "" : "s"} de palete
                </span>
              </span>
              <span className="text-right">
                <span className="kpi-rotulo hidden sm:block">CHEP em aberto</span>
                <span className="saldo-total block text-sky-400">
                  {fmt(notasPaleteFiltradas.reduce((acc, p) => acc + Math.max(0, p.saldo), 0))}
                </span>
              </span>
              <span />
            </div>
            <div className="pl-[72px] pr-[18px] pb-4 pt-0.5 max-sm:pl-[18px]">
              {notasPaleteFiltradas.map((p) => {
                const zerada = p.saldo <= 0;
                const pct = p.inicial > 0 ? Math.max(4, Math.round((p.saldo / p.inicial) * 100)) : 4;
                return (
                  <div key={p.nota.id} className="saldo-of">
                    <span className="font-mono text-[13px] text-white whitespace-nowrap">OF {p.ofNumero}</span>
                    <span className="saldo-of-nf font-mono text-xs text-brand-label whitespace-nowrap">
                      NF pal <span className="text-brand-light">{p.nota.numero || "—"}</span>
                      {p.nota.conferir && <span className="ml-1.5 text-[10px] text-amber-400">a conferir</span>}
                    </span>
                    <span className="saldo-of-nf font-mono text-[11px] whitespace-nowrap">
                      {p.divergencia ? (
                        <span className="text-amber-400" title="A NF de palete não bate com o que chegou">
                          ⚠ {p.divergencia}
                        </span>
                      ) : (
                        <span className="text-brand-muted">nota = físico</span>
                      )}
                    </span>
                    <span className="saldo-barra">
                      <span
                        className="saldo-barra-fill"
                        data-zerado={zerada}
                        style={{ width: `${zerada ? 4 : pct}%` }}
                      />
                    </span>
                    <span
                      className={`font-mono text-[13px] whitespace-nowrap text-right min-w-[74px] ${
                        zerada ? "text-brand-muted" : "text-sky-400"
                      }`}
                    >
                      {fmt(p.saldo)} de {fmt(p.inicial)} CHEP
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {gruposFiltrados.length === 0 ? (
        <div className="saldo-lista">
          <p className="py-11 px-4 text-center font-mono text-[13px] text-brand-label">
            {busca
              ? "Nenhum produto encontrado para essa busca."
              : filtro === "usadas"
                ? "Nenhuma nota finalizada ainda."
                : filtro === "saldo"
                  ? "Nenhum produto com saldo disponível."
                  : "Nenhuma nota lançada ainda."}
          </p>
        </div>
      ) : (
        <>
          <div className="saldo-lista">
            {gruposFiltrados.map((grupo) => {
              const aberto = gruposAbertos.has(grupo.key) || !!busca;
              const zerado = grupo.saldoCxTotal <= 0;
              const caixasDoGrupo = filtro === "usadas" ? grupo.recebidoCxTotal : grupo.saldoCxTotal;
              const paletesDoGrupo = paletesDe(caixasDoGrupo, grupo.cxp);
              const comSaldo = grupo.notas.filter((n) => n.saldoCx > 0).length;
              const qtdOfs = grupo.notas.length;
              const ofPlural = qtdOfs === 1 ? "OF" : "OFs";
              const usadas = filtro === "usadas";

              return (
                <div key={grupo.key} className="saldo-linha">
                  <button
                    type="button"
                    onClick={() => toggleGrupo(grupo.key)}
                    aria-expanded={aberto}
                    className="saldo-cabecalho"
                  >
                    <span className="saldo-icone" data-zerado={zerado}>
                      <Icon icon="tabler:box" width={19} />
                    </span>

                    <span className="min-w-0">
                      {/* No celular o nome quebra em duas linhas; truncar so a partir
                          de sm, onde ha largura sobrando. */}
                      <span className="saldo-nome sm:truncate">{grupo.nome}</span>
                      <span className="saldo-meta">
                        {usadas
                          ? `${qtdOfs} ${ofPlural} ${qtdOfs === 1 ? "usada" : "usadas"}`
                          : filtro === "saldo"
                            ? `${qtdOfs} ${ofPlural} com saldo`
                            : `${qtdOfs} ${ofPlural} · ${zerado ? "sem saldo" : `${comSaldo} com saldo`}`}
                      </span>
                    </span>

                    <span className="text-right">
                      {/* Em "Usadas" o saldo e sempre zero: o numero util ali e
                          quanto ja passou por essas notas. */}
                      <span className="kpi-rotulo hidden sm:block">
                        {usadas ? "Caixas usadas" : "Caixas disp."}
                      </span>
                      <span className="saldo-total block" data-zerado={zerado}>
                        {fmt(caixasDoGrupo)}
                      </span>
                      {paletesDoGrupo !== null && paletesDoGrupo > 0 && (
                        <span className="block font-mono text-[11px] text-brand-light">{fmt(paletesDoGrupo)} pal</span>
                      )}
                      {!usadas && grupo.valorSaldoTotal > 0 && (
                        <span className="block font-mono text-[11px] text-brand-light">
                          {fmtMoeda(grupo.valorSaldoTotal)}
                        </span>
                      )}
                    </span>

                    <span className="saldo-chevron" data-aberto={aberto} aria-hidden="true">
                      <Icon icon="tabler:chevron-down" width={18} />
                    </span>
                  </button>

                  <div className="saldo-detalhe" data-aberto={aberto}>
                    <div>
                      <div className="pl-[72px] pr-[18px] pb-4 pt-0.5 max-sm:pl-[18px]">
                        {grupo.notas.map((item) => {
                          const notaZerada = item.saldoCx <= 0;
                          const paletesDaNota = paletesDe(item.saldoCx, item.cxp);
                          // Proporcao do que ainda resta desta OF, para bater com o
                          // "X de Y" ao lado -- ambos usam o recebido como base.
                          const pct = item.inicialCx > 0
                            ? Math.max(4, Math.round((item.saldoCx / item.inicialCx) * 100))
                            : 4;

                          return (
                            <div key={item.nota.id} className="saldo-of">
                              <span className="font-mono text-[13px] text-white whitespace-nowrap">
                                OF {item.ofNumero}
                              </span>
                              <span className="saldo-of-nf font-mono text-xs text-brand-label whitespace-nowrap">
                                NF prod <span className="text-brand-light">{item.nota.numero || "—"}</span>
                              </span>
                              <span className="saldo-of-nf font-mono text-xs text-brand-label whitespace-nowrap">
                                NF pal <span className="text-brand-light">{item.nota.nf_palete || "—"}</span>
                              </span>
                              <span className="saldo-barra">
                                <span
                                  className="saldo-barra-fill"
                                  data-zerado={notaZerada}
                                  style={{ width: `${notaZerada ? 4 : pct}%` }}
                                />
                              </span>
                              <span className="flex flex-col items-end gap-1 text-right min-w-[74px]">
                                <span
                                  className={`font-mono text-[13px] whitespace-nowrap ${
                                    notaZerada ? "text-brand-muted" : "text-emerald-400"
                                  }`}
                                >
                                  {fmt(item.saldoCx)} de {fmt(item.inicialCx)} cx
                                </span>
                                {paletesDaNota !== null && !notaZerada && (
                                  <span className="font-mono text-[11px] text-brand-light">{fmt(paletesDaNota)} pal</span>
                                )}

                                {editando === item.nota.id ? (
                                  <span className="flex flex-col items-end gap-1">
                                    <span className="flex items-center gap-1">
                                      <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        autoFocus
                                        value={valorInput}
                                        onChange={(e) => setValorInput(e.target.value)}
                                        placeholder="R$/cx"
                                        className="input-field h-7 w-[92px] px-2 py-1 text-right text-xs"
                                        aria-label={`Valor por caixa da OF ${item.ofNumero}`}
                                      />
                                      <button
                                        type="button"
                                        onClick={() => salvarValor(item.nota.ids)}
                                        disabled={salvandoValor}
                                        className="mov-icon-btn"
                                        title="Salvar valor"
                                        aria-label="Salvar valor"
                                      >
                                        <Icon icon="tabler:check" width={14} />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => { setEditando(null); setErroValor(""); }}
                                        className="mov-icon-btn"
                                        title="Cancelar"
                                        aria-label="Cancelar"
                                      >
                                        <Icon icon="tabler:x" width={14} />
                                      </button>
                                    </span>
                                    {erroValor && (
                                      <span className="text-[10px] text-red-400">{erroValor}</span>
                                    )}
                                  </span>
                                ) : (
                                  <span className="flex items-center gap-1.5 font-mono text-[11px]">
                                    <span className={item.valorUnitario > 0 ? "text-brand-light" : "text-amber-400"}>
                                      {item.valorUnitario > 0 ? `${fmtMoeda(item.valorUnitario)}/cx` : "sem valor"}
                                    </span>
                                    {podeEditar && (
                                      <button
                                        type="button"
                                        onClick={() => abrirEdicao(item.nota.id, item.valorUnitario)}
                                        className="mov-icon-btn"
                                        title="Editar valor"
                                        aria-label={`Editar valor da OF ${item.ofNumero}`}
                                      >
                                        <Icon icon="tabler:pencil" width={13} />
                                      </button>
                                    )}
                                  </span>
                                )}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <p className="mt-3.5 text-right font-mono text-xs text-brand-label">
            {gruposFiltrados.length} de {grupos.length} produtos
          </p>
        </>
      )}
    </div>
  );
}
