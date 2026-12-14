"use server";

import { createClient } from "@/lib/supabase/server";
import { getTenant } from "@/lib/tenant";
import { exigirRole } from "@/lib/permissoes";
import { revalidatePath } from "next/cache";
import { logAuditoria } from "@/lib/auditoria";
import { z } from "zod";
import { OF_DESCONHECIDA } from "@/lib/paletes";
import { duplicataNaEntrada, mensagemOfSaidaRepetida, variantesNf, type NotaLancada } from "@/lib/duplicatas";

const schemaNotaInput = z
  .object({
    tipo: z.enum(["produto", "palete"]),
    numero: z.string().max(100).nullable(),
    nf_palete: z.string().max(100).nullable().optional(),
    produto_id: z.string().uuid().nullable(),
    quantidade_inicial: z.number().nonnegative().max(9999999),
    valor_unitario: z.number().nonnegative().max(9999999).optional(),
    // So na nota de palete: o que chegou de verdade (a NF pode dizer outra coisa).
    fisico_quantidade: z.number().int().nonnegative().max(9999).nullable().optional(),
    fisico_tipo: z.enum(["PBR", "CHEP"]).nullable().optional(),
    observacao: z.string().max(500).nullable(),
  })
  .refine((n) => (n.tipo === "produto" ? !!n.produto_id : n.produto_id === null), {
    message: "Nota de produto exige um produto; nota de palete nao usa produto.",
  })
  // Nota de palete sem numero so existe como registro do fisico (chegou so
  // PBR, sem nota): 0 CHEP e o fisico preenchido. CHEP > 0 exige a NF.
  .refine(
    (n) =>
      n.tipo === "produto" ||
      !!n.numero?.trim() ||
      (n.quantidade_inicial === 0 && (n.fisico_quantidade ?? 0) > 0),
    { message: "Informe o numero da NF de palete (ou registre so o fisico, com 0 CHEP)." }
  )
  .refine((n) => n.tipo === "produto" || Number.isInteger(n.quantidade_inicial), {
    message: "A quantidade de paletes CHEP deve ser um numero inteiro.",
  });

const schemaEntrada = z.object({
  numero: z.string().trim().min(1).max(100),
  observacao: z.string().max(500).nullable(),
  transportadora: z.string().max(100).nullable(),
  notas: z.array(schemaNotaInput).min(1).max(50),
});

// Todo carregamento tem uma OF de saida, e ela e o que o fechamento agrupa.
// Como as duas telas que dao saida passam por estas actions, exigir aqui
// cobre os dois caminhos.
const campoOfSaida = z
  .string()
  .trim()
  .min(1, { message: "Numero da OF de saida e obrigatorio." })
  .max(100);

const schemaSaida = z.object({
  nota_id: z.string().uuid(),
  quantidade: z.number().positive().max(9999999),
  observacao: z.string().max(500).nullable(),
  of_saida: campoOfSaida,
});

const schemaSaidaMulti = z.object({
  itens: z
    .array(
      z.object({
        nota_id: z.string().uuid(),
        quantidade: z.number().positive().max(9999999),
      })
    )
    .min(1)
    .max(50),
  observacao: z.string().max(500).nullable(),
  of_saida: campoOfSaida,
});

type DadosEntrada = z.infer<typeof schemaEntrada>;
type DadosSaida = z.infer<typeof schemaSaida>;
type DadosSaidaMulti = z.infer<typeof schemaSaidaMulti>;

function mapErroRpc(msg: string): string {
  if (msg.includes("OF_OBRIGATORIA")) return "Numero da OF e obrigatorio.";
  if (msg.includes("TENANT_NAO_ENCONTRADO")) return "Tenant nao encontrado.";
  if (msg.includes("NOTA_NAO_ENCONTRADA")) return "Nota nao encontrada.";
  if (msg.includes("QUANTIDADE_INVALIDA")) return "Quantidade invalida.";
  if (msg.includes("ITENS_OBRIGATORIOS")) return "Adicione ao menos uma nota.";
  if (msg.includes("notas_palete_of_nf_uidx")) return "Esta OF ja tem essa NF de palete. Para corrigir, use Editar no painel Paletes.";
  if (msg.includes("ENTRADA_DUPLICADA")) return "Esta entrada ja foi registrada.";
  const saldo = msg.match(/SALDO_INSUFICIENTE:([\d.]+)/);
  if (saldo) return `Saldo insuficiente. Disponivel: ${Number(saldo[1])}.`;
  return "Erro ao processar a operacao.";
}

export async function criarEntradaOF(dados: DadosEntrada) {
  try { await exigirRole("admin", "operador"); } catch { return { erro: "Sem permissao para registrar entradas." }; }

  const parse = schemaEntrada.safeParse(dados);
  if (!parse.success) return { erro: parse.error.issues[0].message };

  const supabase = await createClient();
  const tenant = await getTenant();
  if (!tenant) return { erro: "Tenant nao encontrado." };

  // "NF obrigatoria" (configuracao do usuario): cada produto precisa da NF do
  // produto. A NF de palete nao entra aqui: palete pode chegar sem nota.
  if (tenant.nota_obrigatoria && parse.data.notas.some((n) => n.tipo === "produto" && !n.numero?.trim())) {
    return { erro: "NF obrigatoria: informe a NF do produto em todas as linhas." };
  }

  // NF ou OF que ja foi lancada nao entra de novo (a tela avisa antes, mas quem
  // decide e aqui). Para corrigir uma nota existente: Conferencia ou Paletes.
  const variantes = parse.data.notas.flatMap((n) => variantesNf(n.numero));
  const campos = "numero, tipo, created_at, ofs!inner(numero)";
  const [daOf, comMesmaNf] = await Promise.all([
    supabase.from("notas").select(campos).eq("tenant_id", tenant.id).eq("ofs.numero", parse.data.numero),
    variantes.length > 0
      ? supabase.from("notas").select(campos).eq("tenant_id", tenant.id).in("numero", [...new Set(variantes)])
      : Promise.resolve({ data: [], error: null }),
  ]);
  // Sem conseguir conferir, nao grava: gravar no escuro e o que duplicaria.
  if (daOf.error || comMesmaNf.error) return { erro: "Nao foi possivel conferir duplicatas. Tente de novo." };
  const lancadas = [...(daOf.data ?? []), ...(comMesmaNf.data ?? [])].map((n): NotaLancada => ({
    numero: n.numero,
    tipo: n.tipo as NotaLancada["tipo"],
    ofNumero: (n.ofs as unknown as { numero: string }).numero,
    createdAt: n.created_at,
  }));
  const repetida = duplicataNaEntrada(parse.data.numero, parse.data.notas, lancadas);
  if (repetida) return { erro: repetida };

  // Valida que os produtos referenciados pertencem ao tenant.
  const produtoIds = [...new Set(
    parse.data.notas.map((n) => n.produto_id).filter((id): id is string => !!id)
  )];
  if (produtoIds.length > 0) {
    const { data: produtos } = await supabase
      .from("produtos")
      .select("id")
      .eq("tenant_id", tenant.id)
      .in("id", produtoIds);
    const encontrados = new Set((produtos ?? []).map((p) => p.id));
    if (produtoIds.some((id) => !encontrados.has(id))) {
      return { erro: "Produto invalido para este tenant." };
    }
  }

  // Cria OF + notas + movimentacoes de entrada de forma atomica.
  const { data, error } = await supabase.rpc("of_criar_entrada", {
    p_numero: parse.data.numero,
    p_observacao: parse.data.observacao,
    p_transportadora: parse.data.transportadora,
    p_notas: parse.data.notas.map((n) => ({
      tipo: n.tipo,
      numero: n.numero,
      nf_palete: n.nf_palete ?? null,
      produto_id: n.produto_id,
      quantidade_inicial: n.quantidade_inicial,
      valor_unitario: n.tipo === "produto" ? n.valor_unitario ?? 0 : 0,
      fisico_quantidade: n.tipo === "palete" ? n.fisico_quantidade ?? null : null,
      fisico_tipo: n.tipo === "palete" ? n.fisico_tipo ?? null : null,
      observacao: n.observacao,
    })),
  });

  if (error) return { erro: mapErroRpc(error.message) };

  // Fica no historico mesmo se a entrada for excluida depois.
  await logAuditoria({
    acao: "criar_entrada",
    tabela: "ofs",
    registro_id: data as string,
    tenant_id: tenant.id,
    detalhes: {
      of: parse.data.numero,
      notas: parse.data.notas.map((n) => ({ tipo: n.tipo, nf: n.numero, produto_id: n.produto_id, quantidade: n.quantidade_inicial })),
    },
  });

  revalidatePath("/ordens-frete");
  revalidatePath("/conferencia");
  revalidatePath("/estoque");
  revalidatePath("/dashboard");
  return { sucesso: true, id: data as string };
}

const schemaEditarValor = z.object({
  // A mesma NF pode estar em duas linhas: o preco muda nas duas de uma vez.
  nota_ids: z.array(z.string().uuid()).min(1).max(20),
  valor_unitario: z.number().nonnegative().max(9999999),
});

/**
 * Ajusta o valor unitario (R$/caixa) de uma nota de entrada ja existente.
 * Serve para preencher o valor das entradas antigas (que entraram com 0) ou
 * corrigir um valor digitado errado. Recalcula o valor do estoque na hora,
 * pois a view estoque_atual soma (saldo x valor_unitario) das notas.
 */
export async function editarValorNota(dados: z.infer<typeof schemaEditarValor>) {
  try { await exigirRole("admin"); } catch { return { erro: "Sem permissao para editar o valor das entradas." }; }

  const parse = schemaEditarValor.safeParse(dados);
  if (!parse.success) return { erro: "Valor invalido." };

  const supabase = await createClient();
  const tenant = await getTenant();
  if (!tenant) return { erro: "Tenant nao encontrado." };

  const { error } = await supabase
    .from("notas")
    .update({ valor_unitario: parse.data.valor_unitario })
    .in("id", parse.data.nota_ids)
    .eq("tenant_id", tenant.id)
    .eq("tipo", "produto");

  if (error) return { erro: "Erro ao atualizar o valor da entrada." };

  await logAuditoria({
    acao: "editar_valor_nota",
    tabela: "notas",
    registro_id: parse.data.nota_ids[0],
    tenant_id: tenant.id,
    detalhes: { valor_unitario: parse.data.valor_unitario, notas: parse.data.nota_ids },
  });

  revalidatePath("/ordens-frete");
  revalidatePath("/relatorios");
  revalidatePath("/dashboard");
  return { sucesso: true };
}

export async function registrarSaidaNota(dados: DadosSaida) {
  try { await exigirRole("admin", "operador"); } catch { return { erro: "Sem permissao para registrar saidas." }; }

  const parse = schemaSaida.safeParse(dados);
  if (!parse.success) return { erro: parse.error.issues[0].message };

  const supabase = await createClient();
  const tenant = await getTenant();
  if (!tenant) return { erro: "Tenant nao encontrado." };

  // Valida saldo, cria a baixa e a movimentacao de saida de forma atomica.
  const { error } = await supabase.rpc("of_registrar_saida", {
    p_nota_id: parse.data.nota_id,
    p_quantidade: parse.data.quantidade,
    p_observacao: parse.data.observacao,
    p_of_saida: parse.data.of_saida,
  });

  if (error) return { erro: mapErroRpc(error.message) };

  await logAuditoria({
    acao: "registrar_saida",
    tabela: "nota_baixas",
    registro_id: parse.data.of_saida,
    tenant_id: tenant.id,
    detalhes: { of_saida: parse.data.of_saida, itens: [{ nota_id: parse.data.nota_id, quantidade: parse.data.quantidade }] },
  });

  revalidatePath("/ordens-frete");
  revalidatePath("/conferencia");
  revalidatePath("/estoque");
  revalidatePath("/dashboard");
  return { sucesso: true };
}

/**
 * Saida de uma remessa distribuida em varias notas. A RPC roda as baixas numa
 * unica transacao: se qualquer nota falhar por saldo, nenhuma e gravada.
 */
export async function registrarSaidaMultiNota(dados: DadosSaidaMulti) {
  try { await exigirRole("admin", "operador"); } catch { return { erro: "Sem permissao para registrar saidas." }; }

  const parse = schemaSaidaMulti.safeParse(dados);
  if (!parse.success) return { erro: parse.error.issues[0].message };

  const supabase = await createClient();
  const tenant = await getTenant();
  if (!tenant) return { erro: "Tenant nao encontrado." };

  // OF de saida que ja teve produto nao recebe produto de novo. Dar baixa so de
  // paletes numa OF que ja saiu continua valendo (esqueceu o CHEP na hora).
  const [doItem, daOfSaida] = await Promise.all([
    supabase
      .from("notas")
      .select("id")
      .eq("tenant_id", tenant.id)
      .eq("tipo", "produto")
      .in("id", parse.data.itens.map((i) => i.nota_id))
      .limit(1),
    supabase
      .from("nota_baixas")
      .select("created_at, notas!inner(tipo)")
      .eq("tenant_id", tenant.id)
      .eq("of_saida", parse.data.of_saida)
      .eq("notas.tipo", "produto")
      .limit(1),
  ]);
  if (doItem.error || daOfSaida.error) return { erro: "Nao foi possivel conferir duplicatas. Tente de novo." };
  if (doItem.data.length > 0 && daOfSaida.data.length > 0) {
    return { erro: mensagemOfSaidaRepetida(parse.data.of_saida, daOfSaida.data[0].created_at) };
  }

  const { error } = await supabase.rpc("of_registrar_saida_multi", {
    p_itens: parse.data.itens.map((i) => ({
      nota_id: i.nota_id,
      quantidade: i.quantidade,
    })),
    p_observacao: parse.data.observacao,
    p_of_saida: parse.data.of_saida,
  });

  if (error) return { erro: mapErroRpc(error.message) };

  await logAuditoria({
    acao: "registrar_saida",
    tabela: "nota_baixas",
    registro_id: parse.data.of_saida,
    tenant_id: tenant.id,
    detalhes: { of_saida: parse.data.of_saida, itens: parse.data.itens },
  });

  revalidatePath("/ordens-frete");
  revalidatePath("/conferencia");
  revalidatePath("/estoque");
  revalidatePath("/dashboard");
  return { sucesso: true };
}

/** Estorna uma saida. Sao varios ids quando a NF estava lancada em duas linhas. */
export async function estornarSaida(ids: string[]) {
  try { await exigirRole("admin", "operador"); } catch { return { erro: "Sem permissao para estornar saidas." }; }

  if (!z.array(z.string().uuid()).min(1).max(20).safeParse(ids).success) return { erro: "ID invalido." };

  const supabase = await createClient();
  const tenant = await getTenant();
  if (!tenant) return { erro: "Tenant nao encontrado." };

  const { data: baixas } = await supabase
    .from("nota_baixas")
    .select("id, nota_id, quantidade")
    .in("id", ids)
    .eq("tenant_id", tenant.id);

  // A movimentacao de saida vinculada e removida em cascata (baixa_id).
  const { error } = await supabase
    .from("nota_baixas")
    .delete()
    .in("id", ids)
    .eq("tenant_id", tenant.id);

  if (error) return { erro: "Erro ao estornar a saida." };

  await logAuditoria({
    acao: "estornar_saida",
    tabela: "nota_baixas",
    registro_id: ids[0],
    tenant_id: tenant.id,
    detalhes: { baixas },
  });

  revalidatePath("/ordens-frete");
  revalidatePath("/conferencia");
  revalidatePath("/estoque");
  revalidatePath("/dashboard");
  return { sucesso: true };
}

/**
 * Estorna um carregamento inteiro: apaga todas as baixas que compartilham a
 * mesma OF de saida. As movimentacoes de saida saem em cascata (baixa_id) e o
 * saldo das notas volta sozinho, porque e calculado a partir das baixas.
 */
export async function estornarCarregamento(ofSaida: string) {
  try { await exigirRole("admin", "operador"); } catch { return { erro: "Sem permissao para estornar saidas." }; }

  const parse = campoOfSaida.safeParse(ofSaida);
  if (!parse.success) return { erro: "OF de saida invalida." };
  // As baixas "ja saiu, nao sei a OF" do historico compartilham esta chave e
  // nao sao um carregamento: estornar todas de uma vez desfaria a conferencia.
  if (parse.data === OF_DESCONHECIDA) {
    return { erro: "Estas baixas nao sao um carregamento. Estorne uma por uma." };
  }

  const supabase = await createClient();
  const tenant = await getTenant();
  if (!tenant) return { erro: "Tenant nao encontrado." };

  const { data: alvos } = await supabase
    .from("nota_baixas")
    .select("id")
    .eq("tenant_id", tenant.id)
    .eq("of_saida", parse.data);

  if (!alvos || alvos.length === 0) return { erro: "Carregamento nao encontrado." };

  const { error } = await supabase
    .from("nota_baixas")
    .delete()
    .eq("tenant_id", tenant.id)
    .eq("of_saida", parse.data);

  if (error) return { erro: "Erro ao estornar o carregamento." };

  await logAuditoria({
    acao: "estornar_carregamento",
    tabela: "nota_baixas",
    registro_id: parse.data,
    tenant_id: tenant.id,
    detalhes: { of_saida: parse.data, baixas_estornadas: alvos.length },
  });

  revalidatePath("/ordens-frete");
  revalidatePath("/conferencia");
  revalidatePath("/estoque");
  revalidatePath("/dashboard");
  return { sucesso: true, estornadas: alvos.length };
}

export async function excluirOF(id: string) {
  try { await exigirRole("admin"); } catch { return { erro: "Sem permissao para excluir ordens de frete." }; }

  if (!z.string().uuid().safeParse(id).success) return { erro: "ID invalido." };

  const supabase = await createClient();
  const tenant = await getTenant();
  if (!tenant) return { erro: "Tenant nao encontrado." };

  const { data: of } = await supabase
    .from("ofs")
    .select("numero, notas(id)")
    .eq("id", id)
    .eq("tenant_id", tenant.id)
    .single();

  if (!of) return { erro: "Ordem de frete nao encontrada." };

  // O cascade (ofs -> notas -> nota_baixas -> movimentacoes) apagaria tambem as
  // saidas ja registradas nesta OF, sumindo com historico de estoque sem aviso.
  // Exigir o estorno antes torna essa perda explicita e reversivel.
  const notaIds = ((of.notas as { id: string }[] | null) ?? []).map((n) => n.id);
  if (notaIds.length > 0) {
    const { count } = await supabase
      .from("nota_baixas")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenant.id)
      .in("nota_id", notaIds);

    if (count && count > 0) {
      return {
        erro: `Esta entrada ja teve ${count} saida(s). Estorne as saidas antes de excluir a entrada.`,
      };
    }
  }

  // As notas sao removidas em cascata pelo banco (on delete cascade).
  const { error } = await supabase
    .from("ofs")
    .delete()
    .eq("id", id)
    .eq("tenant_id", tenant.id);

  if (error) return { erro: "Erro ao excluir a ordem de frete." };

  await logAuditoria({
    acao: "excluir_of",
    tabela: "ofs",
    registro_id: id,
    tenant_id: tenant.id,
    detalhes: { numero: of?.numero },
  });

  revalidatePath("/ordens-frete");
  revalidatePath("/conferencia");
  revalidatePath("/estoque");
  revalidatePath("/dashboard");
  return { sucesso: true };
}
