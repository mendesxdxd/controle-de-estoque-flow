"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { verificarAdmin } from "@/lib/admin";
import { revalidatePath } from "next/cache";
import { logAuditoria } from "@/lib/auditoria";

async function listAllUsers(admin: ReturnType<typeof createAdminClient>) {
  let page = 1;
  const perPage = 1000;
  const { data: first } = await admin.auth.admin.listUsers({ page, perPage });
  const allUsers = [...(first?.users ?? [])];
  while (allUsers.length === page * perPage) {
    page++;
    const { data } = await admin.auth.admin.listUsers({ page, perPage });
    const users = data?.users ?? [];
    if (users.length === 0) break;
    allUsers.push(...users);
  }
  return allUsers;
}

export async function listarTenants() {
  await verificarAdmin();
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("tenants")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) return { erro: "Erro ao listar empresas.", tenants: [] };
  return { tenants: data ?? [] };
}

export async function criarTenant(nome: string, capacidadeArmazem: number | null) {
  await verificarAdmin();
  if (!nome.trim()) return { erro: "Nome e obrigatorio." };
  if (capacidadeArmazem !== null && capacidadeArmazem < 0) return { erro: "Capacidade invalida." };

  const admin = createAdminClient();
  const { error } = await admin
    .from("tenants")
    .insert({ nome: nome.trim(), capacidade_armazem: capacidadeArmazem });
  if (error) return { erro: "Erro ao criar empresa." };
  revalidatePath("/admin");
  return { sucesso: true };
}

export async function excluirTenant(id: string, senhaAdmin: string) {
  await verificarAdmin();

  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(id)) return { erro: "ID invalido." };

  const supabase = await (await import("@/lib/supabase/server")).createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email) return { erro: "Nao autenticado." };

  const { error: authError } = await supabase.auth.signInWithPassword({
    email: user.email,
    password: senhaAdmin,
  });
  if (authError) return { erro: "Senha incorreta." };

  const admin = createAdminClient();
  const { data: perfis } = await admin.from("perfis").select("user_id").eq("tenant_id", id);

  // As OFs vem primeiro: apaga-las leva junto notas, baixas e as movimentacoes
  // ligadas a elas (cascade). As notas seguram os produtos (RESTRICT), entao
  // deixa-las para depois fazia a exclusao parar no meio, ja sem movimentacoes.
  const tabelas = ["ofs", "movimentacoes", "produtos", "categorias", "perfis"] as const;
  for (const tabela of tabelas) {
    const { error } = await admin.from(tabela).delete().eq("tenant_id", id);
    if (error) return { erro: `Erro ao excluir ${tabela} da empresa.` };
  }

  for (const perfil of perfis ?? []) {
    await admin.auth.admin.deleteUser(perfil.user_id);
  }

  const { error } = await admin.from("tenants").delete().eq("id", id);
  if (error) return { erro: "Erro ao excluir empresa." };

  await logAuditoria({
    acao: "excluir_tenant",
    tabela: "tenants",
    registro_id: id,
    detalhes: { usuarios_removidos: perfis?.length ?? 0 },
  });

  revalidatePath("/admin");
  return { sucesso: true };
}

export async function atualizarTenant(id: string, nome: string, capacidadeArmazem: number | null, notaObrigatoria: boolean = false) {
  await verificarAdmin();
  if (!nome.trim()) return { erro: "Nome e obrigatorio." };
  if (capacidadeArmazem !== null && capacidadeArmazem < 0) return { erro: "Capacidade invalida." };

  const admin = createAdminClient();
  const { error } = await admin
    .from("tenants")
    .update({ nome: nome.trim(), capacidade_armazem: capacidadeArmazem, nota_obrigatoria: notaObrigatoria })
    .eq("id", id);
  if (error) return { erro: "Erro ao atualizar empresa." };
  revalidatePath("/admin");
  revalidatePath(`/admin/clientes/${id}`);
  return { sucesso: true };
}

export async function listarUsuariosTenant(tenantId: string) {
  await verificarAdmin();
  const admin = createAdminClient();

  const { data: perfis } = await admin
    .from("perfis")
    .select("user_id, pode_fechamento, nota_obrigatoria, nome, role")
    .eq("tenant_id", tenantId);

  if (!perfis || perfis.length === 0) return { usuarios: [] };

  const allUsers = await listAllUsers(admin);
  const perfilMap = new Map(perfis.map((p) => [p.user_id, p]));
  const usuarios = allUsers
    .filter((u) => perfilMap.has(u.id))
    .map((u) => {
      const perfil = perfilMap.get(u.id)!;
      return {
        id: u.id,
        email: u.email,
        created_at: u.created_at,
        last_sign_in_at: u.last_sign_in_at,
        pode_fechamento: perfil.pode_fechamento ?? false,
        nota_obrigatoria: perfil.nota_obrigatoria ?? false,
        nome: perfil.nome ?? null,
        role: (perfil.role as "admin" | "operador" | "visualizador") ?? "admin",
      };
    });

  return { usuarios };
}

export async function criarUsuarioTenant(
  email: string,
  senha: string,
  tenantId: string,
  podeFechamento: boolean,
  nome: string
) {
  await verificarAdmin();
  if (!email.trim()) return { erro: "Email e obrigatorio." };
  if (!senha || senha.length < 8) return { erro: "Senha deve ter pelo menos 8 caracteres." };

  const admin = createAdminClient();

  const { data, error } = await admin.auth.admin.createUser({
    email: email.trim(),
    password: senha,
    email_confirm: true,
  });

  if (error) return { erro: error.message ?? "Erro ao criar usuario." };

  const { error: perfilError } = await admin
    .from("perfis")
    .insert({ user_id: data.user.id, tenant_id: tenantId, pode_fechamento: podeFechamento, nome, role: "visualizador" });

  if (perfilError) {
    await admin.auth.admin.deleteUser(data.user.id);
    return { erro: "Erro ao vincular usuario a empresa." };
  }

  revalidatePath(`/admin/clientes/${tenantId}`);
  return { sucesso: true };
}

export async function listarUsuariosSemTenant() {
  await verificarAdmin();
  const admin = createAdminClient();

  const allUsers = await listAllUsers(admin);
  const { data: perfis } = await admin.from("perfis").select("user_id");

  const idsComTenant = new Set((perfis ?? []).map((p) => p.user_id));
  const usuarios = allUsers
    .filter((u) => !idsComTenant.has(u.id))
    .map((u) => ({ id: u.id, email: u.email ?? "" }));

  return { usuarios };
}

export async function vincularUsuarioExistente(
  userId: string,
  tenantId: string,
  nome: string,
  podeFechamento: boolean
) {
  await verificarAdmin();
  const admin = createAdminClient();

  const { error } = await admin
    .from("perfis")
    .insert({ user_id: userId, tenant_id: tenantId, nome, pode_fechamento: podeFechamento, role: "visualizador" });
  if (error) return { erro: "Erro ao vincular usuario." };
  revalidatePath(`/admin/clientes/${tenantId}`);
  return { sucesso: true };
}

export async function atualizarPermissao(
  userId: string,
  tenantId: string,
  campo: "pode_fechamento" | "nota_obrigatoria",
  valor: boolean
) {
  await verificarAdmin();
  const admin = createAdminClient();
  const { error } = await admin
    .from("perfis")
    .update({ [campo]: valor })
    .eq("user_id", userId)
    .eq("tenant_id", tenantId);
  if (error) return { erro: "Erro ao atualizar permissao." };
  revalidatePath(`/admin/clientes/${tenantId}`);
  return { sucesso: true };
}

const ROLES_VALIDAS = ["admin", "operador", "visualizador"] as const;

export async function atualizarRole(
  userId: string,
  tenantId: string,
  role: "admin" | "operador" | "visualizador"
) {
  await verificarAdmin();
  if (!ROLES_VALIDAS.includes(role as typeof ROLES_VALIDAS[number])) {
    return { erro: "Role invalida." };
  }
  const admin = createAdminClient();
  const { error } = await admin
    .from("perfis")
    .update({ role })
    .eq("user_id", userId)
    .eq("tenant_id", tenantId);
  if (error) return { erro: "Erro ao atualizar role." };

  await logAuditoria({
    acao: "atualizar_role",
    tabela: "perfis",
    registro_id: userId,
    tenant_id: tenantId,
    detalhes: { nova_role: role },
  });

  revalidatePath(`/admin/clientes/${tenantId}`);
  return { sucesso: true };
}

export async function desvincularUsuario(userId: string, tenantId: string) {
  await verificarAdmin();
  const admin = createAdminClient();
  const { error } = await admin
    .from("perfis")
    .delete()
    .eq("user_id", userId)
    .eq("tenant_id", tenantId);
  if (error) return { erro: "Erro ao desvincular usuario." };
  revalidatePath(`/admin/clientes/${tenantId}`);
  return { sucesso: true };
}

export async function gerarConvite() {
  await verificarAdmin();
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("convites")
    .insert({})
    .select("token")
    .single();
  if (error) return { erro: "Erro ao gerar convite." };
  revalidatePath("/admin");
  return { token: data.token };
}

export async function listarConvites() {
  await verificarAdmin();
  const admin = createAdminClient();
  const { data } = await admin
    .from("convites")
    .select("id, token, usado, criado_em")
    .order("criado_em", { ascending: false });
  return { convites: data ?? [] };
}

export async function excluirConvite(id: string) {
  await verificarAdmin();
  const admin = createAdminClient();
  const { error } = await admin.from("convites").delete().eq("id", id);
  if (error) return { erro: "Erro ao excluir convite." };
  revalidatePath("/admin");
  return { sucesso: true };
}

export async function excluirUsuarioTenantComSenha(
  userId: string,
  emailUsuario: string,
  tenantId: string,
  senhaAdmin: string
) {
  await verificarAdmin();
  const supabase = await (await import("@/lib/supabase/server")).createClient();
  const { data: { user } } = await supabase.auth.getUser();

  const { error: authError } = await supabase.auth.signInWithPassword({
    email: user!.email!,
    password: senhaAdmin,
  });
  if (authError) return { erro: "Senha incorreta." };

  const admin = createAdminClient();
  const { data: usuarioAlvo } = await admin.auth.admin.getUserById(userId);
  if (usuarioAlvo?.user?.email !== emailUsuario) return { erro: "Email do usuario incorreto." };

  await admin.from("perfis").delete().eq("user_id", userId).eq("tenant_id", tenantId);
  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) return { erro: "Erro ao excluir usuario." };

  revalidatePath(`/admin/clientes/${tenantId}`);
  return { sucesso: true };
}
