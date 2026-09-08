import { createClient } from "@/lib/supabase/server";
import { getTenant } from "@/lib/tenant";
import { Movimentacao } from "@/types";
import AvisoTruncado from "@/components/shared/AvisoTruncado";
import PorNota from "./PorNota";

export default async function PorNotaPage() {
  const supabase = await createClient();
  const tenant = await getTenant();
  if (!tenant) return null;

  // count exato para a tela avisar quando o limite cortar historico.
  const { data: movimentacoes, count: totalMovimentacoes } = await supabase
    .from("movimentacoes")
    .select("*, produtos(id, nome, unidade, caixas_por_palete)", { count: "exact" })
    .eq("tenant_id", tenant.id)
    .or("observacao.neq.AJUSTE_INICIAL,observacao.is.null")
    .order("created_at", { ascending: false })
    .limit(10000);

  return (
    <div className="flex flex-col gap-8">
      <AvisoTruncado
        carregadas={movimentacoes?.length ?? 0}
        total={totalMovimentacoes ?? null}
        registro="movimentações"
      />
      <PorNota movimentacoes={(movimentacoes as Movimentacao[]) ?? []} />
    </div>
  );
}
