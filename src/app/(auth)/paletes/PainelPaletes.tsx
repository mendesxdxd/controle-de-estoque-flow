"use client";

import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { LinhaPalete, NotaPaleteBruta, resumirNotasPalete } from "@/lib/paletes";
import { formatarNumero as fmt } from "@/lib/utils";
import { PaleteTipo } from "@/types";
import { registrarSaidaNota } from "@/app/(auth)/ordens-frete/actions";
import { editarNotaPalete, marcarNotaPaleteConferida } from "./actions";
import Toast from "@/components/shared/Toast";

type Filtro = "abertas" | "conferir" | "zeradas" | "divergentes" | "todas";

/** OF de saida usada quando o CHEP ja saiu mas nao se sabe por qual carregamento. */
const OF_DESCONHECIDA = "SEM OF (histórico)";

type Props = {
  notas: NotaPaleteBruta[];
  pistas: Record<string, string[]>;
  podeEditar: boolean;
};

function fmtData(iso: string) {
  return new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });
}

function inteiro(valor: string): number | null {
  return /^\d+$/.test(valor.trim()) ? Number(valor.trim()) : null;
}

/**
 * Painel das NFs de palete. So o CHEP escrito na nota precisa de saida; o
 * fisico (o que chegou de verdade) aparece para provar a divergencia. Tudo e
 * editavel: cada caminhao pode vir diferente do padrao.
 */
export default function PainelPaletes({ notas, pistas, podeEditar }: Props) {
  const router = useRouter();
  const [filtro, setFiltro] = useState<Filtro>("abertas");
  const [busca, setBusca] = useState("");
  const [aberta, setAberta] = useState<{ id: string; modo: "baixa" | "editar" } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  // Formulario de baixa
  const [ofSaida, setOfSaida] = useState("");
  const [semOf, setSemOf] = useState(false);
  const [qtdBaixa, setQtdBaixa] = useState("");

  // Formulario de edicao
  const [edNf, setEdNf] = useState("");
  const [edChep, setEdChep] = useState("");
  const [edFisico, setEdFisico] = useState("");
  const [edTipo, setEdTipo] = useState<PaleteTipo>("PBR");

  const resumo = useMemo(
    () => resumirNotasPalete(notas, new Map(Object.entries(pistas))),
    [notas, pistas]
  );

  const linhas = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return resumo.linhas.filter((l) => {
      const daAba =
        filtro === "abertas" ? l.emAberto > 0 && !l.conferir
        : filtro === "conferir" ? l.conferir
        : filtro === "zeradas" ? l.emAberto <= 0
        : filtro === "divergentes" ? !!l.divergencia
        : true;
      if (!daAba) return false;
      if (!termo) return true;
      return (
        (l.nf ?? "").toLowerCase().includes(termo) ||
        (l.ofEntrada ?? "").toLowerCase().includes(termo) ||
        l.saidas.some((s) => (s.ofSaida ?? "").toLowerCase().includes(termo)) ||
        l.pistas.some((p) => p.toLowerCase().includes(termo))
      );
    });
  }, [resumo, filtro, busca]);

  const contagem: Record<Filtro, number> = {
    abertas: resumo.notasAbertas,
    conferir: resumo.notasAConferir,
    zeradas: resumo.linhas.filter((l) => l.emAberto <= 0).length,
    divergentes: resumo.notasDivergentes,
    todas: resumo.linhas.length,
  };

  function abrirBaixa(l: LinhaPalete) {
    setAberta({ id: l.id, modo: "baixa" });
    setErro("");
    setSemOf(false);
    setOfSaida(l.pistas.length === 1 ? l.pistas[0] : "");
    setQtdBaixa(String(l.emAberto));
  }

  function abrirEdicao(l: LinhaPalete) {
    setAberta({ id: l.id, modo: "editar" });
    setErro("");
    setEdNf(l.nf ?? "");
    setEdChep(String(l.chepNota));
    setEdFisico(l.fisicoQuantidade == null ? "" : String(l.fisicoQuantidade));
    setEdTipo(l.fisicoTipo ?? "PBR");
  }

  async function salvarBaixa(l: LinhaPalete) {
    const qtd = inteiro(qtdBaixa);
    const of = semOf ? OF_DESCONHECIDA : ofSaida.trim();
    if (!of) return setErro("Informe a OF de saída ou marque que não sabe.");
    if (!qtd || qtd <= 0) return setErro("Informe quantos CHEP saíram (número inteiro).");
    if (qtd > l.emAberto) return setErro(`Esta nota só tem ${fmt(l.emAberto)} CHEP em aberto.`);

    setSalvando(true);
    const r = await registrarSaidaNota({
      nota_id: l.id,
      quantidade: qtd,
      observacao: "Baixa pelo painel de paletes",
      of_saida: of,
    });
    setSalvando(false);
    if (r?.erro) return setErro(r.erro);
    setAberta(null);
    setToast(`Baixa de ${fmt(qtd)} CHEP registrada na NF ${l.nf ?? ""}.`);
    router.refresh();
  }

  async function salvarEdicao(l: LinhaPalete) {
    const chep = inteiro(edChep);
    const fisico = edFisico.trim() ? inteiro(edFisico) : null;
    if (chep === null) return setErro("CHEP na nota deve ser um número inteiro (pode ser 0).");
    if (edFisico.trim() && fisico === null) return setErro("Paletes no físico deve ser um número inteiro.");

    setSalvando(true);
    const r = await editarNotaPalete({
      nota_id: l.id,
      numero: edNf.trim() || null,
      chep,
      fisico_quantidade: fisico,
      fisico_tipo: fisico === null ? null : edTipo,
    });
    setSalvando(false);
    if (r?.erro) return setErro(r.erro);
    setAberta(null);
    setToast("Nota de palete atualizada.");
    router.refresh();
  }

  async function alternarConferida(l: LinhaPalete) {
    setSalvando(true);
    const r = await marcarNotaPaleteConferida({ nota_id: l.id, conferida: l.conferir });
    setSalvando(false);
    if (r?.erro) return setToast(r.erro);
    setToast(l.conferir ? `NF ${l.nf ?? "sem número"} marcada como conferida.` : "Voltou para 'a conferir'.");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-6 romaneio max-w-[1180px]">
      <header>
        <h1 className="page-title">Paletes</h1>
        <p className="page-subtitle">
          NFs de palete: o CHEP escrito na nota é o que precisa de saída. PBR não precisa.
        </p>

        <div className="flex flex-wrap items-center mt-5">
          <div className="kpi">
            <span className="kpi-valor text-sky-400">{fmt(resumo.chepEmAberto)}</span>
            <span className="kpi-rotulo">CHEP a dar saída</span>
          </div>
          <div className="kpi">
            <span className="kpi-valor text-white">{resumo.notasAbertas}</span>
            <span className="kpi-rotulo">NFs abertas</span>
          </div>
          <div className="kpi">
            <span className={`kpi-valor ${resumo.notasAConferir > 0 ? "text-amber-400" : "text-white"}`}>
              {resumo.notasAConferir}
            </span>
            <span className="kpi-rotulo">
              A conferir{resumo.chepAConferir > 0 ? ` · ${fmt(resumo.chepAConferir)} CHEP` : ""}
            </span>
          </div>
          <div className="kpi">
            <span className="kpi-valor text-white">{fmt(resumo.chepSaiu)}</span>
            <span className="kpi-rotulo">CHEP já saiu</span>
          </div>
          <div className="kpi">
            <span className="kpi-valor text-white">{resumo.notasDivergentes}</span>
            <span className="kpi-rotulo">Nota ≠ físico</span>
          </div>
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="seg flex-wrap" role="group" aria-label="Filtrar NFs de palete">
          {([
            { valor: "abertas", rotulo: "Abertas" },
            { valor: "conferir", rotulo: "A conferir" },
            { valor: "zeradas", rotulo: "Zeradas" },
            { valor: "divergentes", rotulo: "Nota ≠ físico" },
            { valor: "todas", rotulo: "Todas" },
          ] as const).map((op) => (
            <button
              key={op.valor}
              type="button"
              data-tipo="neutro"
              aria-pressed={filtro === op.valor}
              onClick={() => setFiltro(op.valor)}
              className="seg-btn normal-case tracking-normal text-[13px] font-medium"
            >
              {op.rotulo} ({contagem[op.valor]})
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-80">
          <Icon icon="tabler:search" width={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-brand-muted" />
          <input
            type="text"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            className="input-field w-full pl-9"
            placeholder="Buscar NF de palete, OF de entrada ou de saída..."
          />
        </div>
      </div>

      {filtro === "conferir" && resumo.notasAConferir > 0 && (
        <p className="text-xs text-brand-light max-w-3xl">
          Estas notas vieram do histórico com o padrão (22 paletes → 16 CHEP na nota; 24 → 24 CHEP;
          NF &quot;0&quot; → só PBR). Confira cada uma no e-mail: em <b>Pistas</b> estão as OFs de saída por
          onde os produtos daquele caminhão saíram. Corrija com <b>Editar</b>, registre o que já saiu com{" "}
          <b>Dar baixa</b> e marque <b>Conferida</b>.
        </p>
      )}

      {resumo.linhas.length === 0 ? (
        <div className="empty-state">
          <Icon icon="tabler:stack-2" width={36} className="text-brand-muted" />
          <p className="empty-state-text">
            Nenhuma NF de palete lançada ainda.
            <br />
            Lance na tela de{" "}
            <Link href="/estoque" className="text-brand-primary underline">Estoque → Entrada</Link>, na seção
            &quot;Nota de palete&quot;.
          </p>
        </div>
      ) : linhas.length === 0 ? (
        <div className="empty-state">
          <Icon icon="tabler:search-off" width={36} className="text-brand-muted" />
          <p className="empty-state-text">Nenhuma NF de palete neste filtro.</p>
        </div>
      ) : (
        <div className="mov-panel p-4 overflow-x-auto">
          <table className="rom-tabela w-full min-w-[980px]">
            <thead>
              <tr>
                <th style={{ width: 76 }}>Entrada</th>
                <th style={{ width: 110 }}>OF entrada</th>
                <th style={{ width: 96 }}>NF palete</th>
                <th style={{ width: 70 }} className="text-right">CHEP nota</th>
                <th>Saídas do CHEP · pistas</th>
                <th style={{ width: 92 }} className="text-right">Em aberto</th>
                <th style={{ width: 120 }} className="text-right">Físico</th>
                {podeEditar && <th style={{ width: 150 }} />}
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => {
                const expandida = aberta?.id === l.id;
                return (
                  <Fragment key={l.id}>
                    <tr>
                      <td className="td-num text-brand-light text-xs">{fmtData(l.createdAt)}</td>
                      <td className="td-num text-white text-xs">{l.ofEntrada ?? "—"}</td>
                      <td className="td-num text-white text-sm">
                        {l.nf ?? <span className="text-brand-muted text-xs">sem NF</span>}
                        {l.conferir && (
                          <span className="block text-[10px] font-bold uppercase tracking-wider text-amber-400">
                            a conferir
                          </span>
                        )}
                      </td>
                      <td className="td-num text-right text-sky-400 text-sm">{fmt(l.chepNota)}</td>
                      <td>
                        <div className="flex flex-wrap gap-1.5 items-center">
                          {l.saidas.map((s) => (
                            <span
                              key={s.id}
                              className="font-mono text-[11px] px-2 py-0.5 rounded bg-sky-500/10 text-sky-300"
                              title={new Date(s.createdAt).toLocaleString("pt-BR")}
                            >
                              {s.ofSaida ?? "sem OF"} · {fmt(s.quantidade)}
                            </span>
                          ))}
                          {l.saidas.length === 0 && l.pistas.length === 0 && (
                            <span className="text-xs text-brand-muted">nenhuma saída</span>
                          )}
                          {l.emAberto > 0 && l.pistas.length > 0 && (
                            <span className="text-[11px] text-brand-muted font-mono" title="OFs de saída por onde os produtos deste caminhão saíram">
                              pistas: {l.pistas.slice(0, 4).join(", ")}
                              {l.pistas.length > 4 ? ` +${l.pistas.length - 4}` : ""}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className={`td-num text-right text-sm font-bold ${l.emAberto > 0 ? "text-sky-400" : "text-brand-muted"}`}>
                        {l.emAberto > 0 ? `${fmt(l.emAberto)} CHEP` : "zerada"}
                      </td>
                      <td className="td-num text-right text-xs">
                        {l.fisicoQuantidade == null ? (
                          <span className="text-brand-muted">não anotado</span>
                        ) : l.divergencia ? (
                          <span className="text-amber-400" title={l.divergencia}>
                            ⚠ {fmt(l.fisicoQuantidade)} {l.fisicoTipo}
                          </span>
                        ) : (
                          <span className="text-brand-light">{fmt(l.fisicoQuantidade)} {l.fisicoTipo} · ok</span>
                        )}
                      </td>
                      {podeEditar && (
                        <td className="text-right whitespace-nowrap">
                          <div className="flex justify-end gap-1">
                            {l.emAberto > 0 && (
                              <button type="button" onClick={() => abrirBaixa(l)} className="btn-action text-xs px-1.5">
                                Dar baixa
                              </button>
                            )}
                            <button type="button" onClick={() => abrirEdicao(l)} className="mov-icon-btn" title="Editar" aria-label={`Editar NF de palete ${l.nf ?? ""}`}>
                              <Icon icon="tabler:pencil" width={13} />
                            </button>
                            {l.conferir && (
                              <button
                                type="button"
                                onClick={() => alternarConferida(l)}
                                disabled={salvando}
                                className="mov-icon-btn text-emerald-400"
                                title="Marcar como conferida"
                                aria-label={`Marcar NF ${l.nf ?? ""} como conferida`}
                              >
                                <Icon icon="tabler:check" width={14} />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>

                    {expandida && aberta?.modo === "baixa" && (
                      <tr>
                        <td colSpan={podeEditar ? 8 : 7} className="bg-sky-500/5">
                          <div className="flex flex-wrap items-end gap-x-6 gap-y-3 py-2">
                            <div className="rom-campo">
                              <label htmlFor={`of-${l.id}`} className="rom-label">OF de saída</label>
                              <input
                                id={`of-${l.id}`}
                                type="text"
                                value={semOf ? OF_DESCONHECIDA : ofSaida}
                                disabled={semOf}
                                onChange={(e) => setOfSaida(e.target.value)}
                                className="rom-input w-48 disabled:opacity-50"
                              />
                              {!semOf && l.pistas.length > 0 && (
                                <div className="flex flex-wrap gap-1 mt-1">
                                  {l.pistas.map((p) => (
                                    <button key={p} type="button" onClick={() => setOfSaida(p)} className="btn-action text-[11px] font-mono px-1">
                                      {p}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                            <label className="flex items-center gap-2 text-xs text-brand-light pb-2">
                              <input type="checkbox" checked={semOf} onChange={(e) => setSemOf(e.target.checked)} />
                              Já saiu, não sei a OF
                            </label>
                            <div className="rom-campo">
                              <label htmlFor={`qtd-${l.id}`} className="rom-label">CHEP que saíram</label>
                              <input
                                id={`qtd-${l.id}`}
                                type="number"
                                min="1"
                                step="1"
                                value={qtdBaixa}
                                onChange={(e) => setQtdBaixa(e.target.value)}
                                className="rom-input text-right w-24"
                              />
                            </div>
                            <div className="flex gap-2 pb-1">
                              <button type="button" onClick={() => salvarBaixa(l)} disabled={salvando} className="btn-primary text-xs">
                                {salvando ? "Salvando..." : "Registrar baixa"}
                              </button>
                              <button type="button" onClick={() => setAberta(null)} className="btn-secondary text-xs">Cancelar</button>
                            </div>
                          </div>
                          {erro && <p className="mov-aviso mb-2" role="alert">{erro}</p>}
                        </td>
                      </tr>
                    )}

                    {expandida && aberta?.modo === "editar" && (
                      <tr>
                        <td colSpan={podeEditar ? 8 : 7} className="bg-brand-primary/5">
                          <div className="flex flex-wrap items-end gap-x-6 gap-y-3 py-2">
                            <div className="rom-campo">
                              <label htmlFor={`nf-${l.id}`} className="rom-label">NF palete</label>
                              <input id={`nf-${l.id}`} type="text" value={edNf} onChange={(e) => setEdNf(e.target.value)} className="rom-input w-32" />
                            </div>
                            <div className="rom-campo">
                              <label htmlFor={`chep-${l.id}`} className="rom-label">CHEP na nota</label>
                              <input id={`chep-${l.id}`} type="number" min="0" step="1" value={edChep} onChange={(e) => setEdChep(e.target.value)} className="rom-input text-right w-24" />
                            </div>
                            <div className="rom-campo">
                              <label htmlFor={`fis-${l.id}`} className="rom-label">Paletes no físico</label>
                              <input id={`fis-${l.id}`} type="number" min="0" step="1" value={edFisico} onChange={(e) => setEdFisico(e.target.value)} className="rom-input text-right w-24" />
                            </div>
                            <div className="rom-campo">
                              <span className="rom-label">Tipo no físico</span>
                              <div className="flex items-center gap-4 py-1.5" role="group" aria-label="Tipo no físico">
                                {(["PBR", "CHEP"] as const).map((t) => (
                                  <button key={t} type="button" aria-pressed={edTipo === t} onClick={() => setEdTipo(t)} className="rom-radio">
                                    <span className="rom-radio-marca" aria-hidden="true" />
                                    {t}
                                  </button>
                                ))}
                              </div>
                            </div>
                            <div className="flex gap-2 pb-1">
                              <button type="button" onClick={() => salvarEdicao(l)} disabled={salvando} className="btn-primary text-xs">
                                {salvando ? "Salvando..." : "Salvar"}
                              </button>
                              <button type="button" onClick={() => setAberta(null)} className="btn-secondary text-xs">Cancelar</button>
                            </div>
                          </div>
                          {l.chepSaiu > 0 && (
                            <p className="text-[11px] text-brand-muted mb-2">
                              Já saíram {fmt(l.chepSaiu)} CHEP desta nota: o CHEP na nota não pode ficar abaixo disso.
                            </p>
                          )}
                          {erro && <p className="mov-aviso mb-2" role="alert">{erro}</p>}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          <p className="mt-3 text-right font-mono text-xs text-brand-label">
            {linhas.length} de {resumo.linhas.length} NFs de palete
          </p>
        </div>
      )}

      {toast && <Toast mensagem={toast} onClose={() => setToast(null)} />}
    </div>
  );
}
