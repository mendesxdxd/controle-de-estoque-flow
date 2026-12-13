import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getTenant } from "@/lib/tenant";
import { OrdemFrete } from "@/types";
import Conferencia, { BaixaDetalhada } from "./Conferencia";

export default async function ConferenciaPage() {
  const supabase = await createClient();
  const tenant = await getTenant();
  if (!tenant) return null;

  const [{ data: ofs }, { data: baixas }, { data: perfis }] = await Promise.all([
    supabase
      .from("ofs")
      .select("*, notas(*, produtos(id, nome, unidade, caixas_por_palete))")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false })
      .limit(2000),
    supabase
      .from("nota_baixas")
      .select(
        "*, notas(id, tipo, numero, nf_palete, produto_id, valor_unitario, quantidade_inicial, fisico_quantidade, fisico_tipo, produtos(id, nome, unidade, caixas_por_palete), ofs(numero))"
      )
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false })
      .limit(10000),
    // O RLS so deixa cada um ver o proprio perfil. Para mostrar quem lancou, o
    // servidor busca apenas os nomes da propria empresa.
    createAdminClient().from("perfis").select("user_id, nome").eq("tenant_id", tenant.id),
  ]);

  const nomes: Record<string, string> = {};
  for (const p of perfis ?? []) if (p.nome?.trim()) nomes[p.user_id] = p.nome.trim();

  return (
    <Conferencia
      ofs={(ofs as OrdemFrete[]) ?? []}
      baixas={(baixas as BaixaDetalhada[]) ?? []}
      nomes={nomes}
      role={tenant.role}
    />
  );
}
