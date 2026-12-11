"use server";

import { createClient } from "@/lib/supabase/server";
import { getTenant } from "@/lib/tenant";
import { exigirRole } from "@/lib/permissoes";
import { revalidatePath } from "next/cache";
import { logAuditoria } from "@/lib/auditoria";
import { z } from "zod";

function revalidarPaletes() {
  revalidatePath("/paletes");
  revalidatePath("/ordens-frete");
  revalidatePath("/conferencia");
  revalidatePath("/estoque");
}

const schemaEditar = z.object({
  nota_id: z.string().uuid(),
  numero: z.string().trim().max(100).nullable(),
  chep: z.number().int().nonnegative().max(9999),
  fisico_quantidade: z.number().int().nonnegative().max(9999).nullable(),
  fisico_tipo: z.enum(["PBR", "CHEP"]).nullable(),
});

/**
 * Corrige uma nota de palete (NF, CHEP da nota, fisico). Cada caminhao pode vir
 * diferente, entao tudo e editavel -- so nao deixa o CHEP ficar abaixo do que
 * ja teve saida, senao o saldo ficaria negativo.
 */
export async function editarNotaPalete(dados: z.infer<typeof schemaEditar>) {
  try { await exigirRole("admin", "operador"); } catch { return { erro: "Sem permissao para editar notas de palete." }; }

  const parse = schemaEditar.safeParse(dados);
  if (!parse.success) return { erro: "Dados invalidos. Use numeros inteiros." };
  const d = parse.data;
  // CHEP so existe com NF de palete; sem NF a nota e so o registro do fisico.
  if (d.chep > 0 && !d.numero) return { erro: "Para ter CHEP na nota, informe o numero da NF de palete." };

  const supabase = await createClient();
  const tenant = await getTenant();
  if (!tenant) return { erro: "Tenant nao encontrado." };

  const { data: saldo } = await supabase
    .from("notas_saldo")
    .select("total_baixado, tipo")
    .eq("nota_id", d.nota_id)
    .eq("tenant_id", tenant.id)
    .single();

  if (!saldo || saldo.tipo !== "palete") return { erro: "Nota de palete nao encontrada." };
  if (d.chep < Number(saldo.total_baixado)) {
    return {
      erro: `Ja sairam ${Number(saldo.total_baixado)} CHEP desta nota. Estorne saidas na Conferencia antes de baixar o CHEP da nota.`,
    };
  }

  const { error } = await supabase
    .from("notas")
    .update({
      numero: d.numero || null,
      quantidade_inicial: d.chep,
      fisico_quantidade: d.fisico_quantidade,
      fisico_tipo: d.fisico_quantidade === null ? null : d.fisico_tipo,
    })
    .eq("id", d.nota_id)
    .eq("tenant_id", tenant.id)
    .eq("tipo", "palete");

  if (error) {
    // Travas do banco (quando aplicadas): nota abaixo do que ja saiu, NF repetida na OF.
    if (error.message.includes("QTD_ABAIXO_BAIXADO")) {
      return { erro: "Ja saiu mais CHEP do que esse valor. Estorne saidas na Conferencia antes." };
    }
    if (error.message.includes("notas_palete_of_nf_uidx")) {
      return { erro: "Esta OF ja tem outra nota de palete com essa NF." };
    }
    return { erro: "Erro ao salvar a nota de palete." };
  }

  await logAuditoria({
    acao: "editar_nota_palete",
    tabela: "notas",
    registro_id: d.nota_id,
    tenant_id: tenant.id,
    detalhes: { numero: d.numero, chep: d.chep, fisico_quantidade: d.fisico_quantidade, fisico_tipo: d.fisico_tipo },
  });

  revalidarPaletes();
  return { sucesso: true };
}

const schemaConferir = z.object({ nota_id: z.string().uuid(), conferida: z.boolean() });

/** Tira (ou devolve) a nota do "a conferir" do historico. */
export async function marcarNotaPaleteConferida(dados: z.infer<typeof schemaConferir>) {
  try { await exigirRole("admin", "operador"); } catch { return { erro: "Sem permissao." }; }

  const parse = schemaConferir.safeParse(dados);
  if (!parse.success) return { erro: "Dados invalidos." };

  const supabase = await createClient();
  const tenant = await getTenant();
  if (!tenant) return { erro: "Tenant nao encontrado." };

  const { error } = await supabase
    .from("notas")
    .update({ conferir: !parse.data.conferida })
    .eq("id", parse.data.nota_id)
    .eq("tenant_id", tenant.id)
    .eq("tipo", "palete");

  if (error) return { erro: "Erro ao atualizar a nota de palete." };

  revalidarPaletes();
  return { sucesso: true };
}
