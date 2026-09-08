import { createClient } from "@/lib/supabase/server";
import { getTenant } from "@/lib/tenant";
import { EstoqueAtualRow, Movimentacao } from "@/types";
import TabelaEstoqueAtual from "./TabelaEstoqueAtual";
import TabelaEstoqueBaixo from "./TabelaEstoqueBaixo";
import FiltroMovimentacoes from "./FiltroMovimentacoes";
import AvisoTruncado from "@/components/shared/AvisoTruncado";

export default async function RelatoriosPage() {
  const supabase = await createClient();
  const tenant = await getTenant();

  if (!tenant) return null;

  // `count` vem junto para a tela saber se o limite cortou historico: sem ele o
  // corte e invisivel e os totais so parecem menores do que deveriam.
  const [{ data: estoqueAtual }, { data: movimentacoes, count: totalMovimentacoes }] =
    await Promise.all([
      supabase.from("estoque_atual").select("*").eq("tenant_id", tenant.id).order("nome"),
      supabase
        .from("movimentacoes")
        .select("*, produtos(id, nome, unidade, caixas_por_palete)", { count: "exact" })
        .eq("tenant_id", tenant.id)
        .or("observacao.neq.AJUSTE_INICIAL,observacao.is.null")
        .order("created_at", { ascending: false })
        .limit(10000),
    ]);

  const podeFechamento = tenant?.pode_fechamento ?? false;
  const capacidadeArmazem = tenant?.capacidade_armazem ?? 0;

  const estoqueBaixo = (estoqueAtual as EstoqueAtualRow[])?.filter(
    (p) => p.estoque_atual <= p.estoque_minimo
  ) ?? [];

  return (
    <div className="flex flex-col gap-12">
      <section className="flex flex-col gap-4">
        <div className="flex items-center justify-between border-b border-zinc-700 pb-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-white">Estoque atual</h2>
          <span className="text-xs text-brand-medium">{estoqueAtual?.length ?? 0} produtos</span>
        </div>
        <TabelaEstoqueAtual
          rows={(estoqueAtual as EstoqueAtualRow[]) ?? []}
          movimentacoes={(movimentacoes as Movimentacao[]) ?? []}
          podeFechamento={podeFechamento}
          capacidadeArmazem={capacidadeArmazem}
          tenantNome={tenant?.nome ?? ""}
        />
      </section>

      {estoqueBaixo.length > 0 && (
        <section className="flex flex-col gap-4">
          <div className="flex items-center justify-between border-b border-zinc-700 pb-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-white">Estoque baixo</h2>
            <span className="text-xs font-semibold text-red-400">{estoqueBaixo.length} produto{estoqueBaixo.length !== 1 ? "s" : ""} abaixo do mínimo</span>
          </div>
          <TabelaEstoqueBaixo rows={estoqueBaixo} />
        </section>
      )}

      <section className="flex flex-col gap-4">
        <div className="flex items-center justify-between border-b border-zinc-700 pb-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-white">Movimentações</h2>
          <span className="text-xs text-brand-medium">{movimentacoes?.length ?? 0} registros</span>
        </div>
        <AvisoTruncado
          carregadas={movimentacoes?.length ?? 0}
          total={totalMovimentacoes ?? null}
          registro="movimentações"
        />
        <FiltroMovimentacoes movimentacoes={(movimentacoes as Movimentacao[]) ?? []} />
      </section>
    </div>
  );
}
