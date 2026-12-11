import { createClient } from "@/lib/supabase/server";
import { getTenant } from "@/lib/tenant";
import { NotaPaleteBruta } from "@/lib/paletes";
import PainelPaletes from "./PainelPaletes";

export default async function PaletesPage() {
  const supabase = await createClient();
  const tenant = await getTenant();
  if (!tenant) return null;

  const [{ data: notas }, { data: saidasProduto }] = await Promise.all([
    // So notas de palete: o saldo e o CHEP escrito na NF, baixado pelas saidas.
    supabase
      .from("notas")
      .select(
        "id, of_id, conferir, numero, quantidade_inicial, fisico_quantidade, fisico_tipo, created_at, ofs(numero), nota_baixas(id, quantidade, of_saida, created_at)"
      )
      .eq("tenant_id", tenant.id)
      .eq("tipo", "palete")
      .order("created_at", { ascending: false })
      .limit(5000),
    // Por onde os produtos de cada caminhao sairam: e a pista para conferir o
    // historico contra o e-mail das saidas.
    supabase
      .from("notas")
      .select("of_id, nota_baixas(of_saida)")
      .eq("tenant_id", tenant.id)
      .eq("tipo", "produto")
      .limit(10000),
  ]);

  const pistas: Record<string, string[]> = {};
  for (const n of (saidasProduto ?? []) as { of_id: string; nota_baixas: { of_saida: string | null }[] | null }[]) {
    const lista = (pistas[n.of_id] ??= []);
    for (const b of n.nota_baixas ?? []) {
      if (b.of_saida && !lista.includes(b.of_saida)) lista.push(b.of_saida);
    }
  }

  const { role } = tenant;

  return (
    <PainelPaletes
      notas={(notas as unknown as NotaPaleteBruta[]) ?? []}
      pistas={pistas}
      podeEditar={role === "admin" || role === "operador"}
    />
  );
}
