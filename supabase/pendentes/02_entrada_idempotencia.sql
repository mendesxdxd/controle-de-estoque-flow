-- PENDENTE: NAO APLICADA. Opcional. Precisa da aprovacao do dono do projeto.
--
-- Protege contra a mesma entrada gravada duas vezes quando a internet cai e o
-- envio se repete. Hoje o app ja trava o duplo clique na tela e recusa NF de
-- palete repetida na mesma OF; o que ainda pode duplicar sao as notas de
-- PRODUTO num reenvio (teste S8 de 2026-12-11).
--
-- ATENCAO ao aplicar:
-- - Troca a assinatura da of_criar_entrada (DROP + CREATE numa transacao). O
--   site antigo continua funcionando: o parametro novo tem default.
-- - Depois de aplicar, o app precisa mandar a chave: em criarEntradaOF, passar
--   p_chave (um crypto.randomUUID() gerado quando o formulario abre/limpa).

create table if not exists public.entradas_idempotencia (
  chave      uuid primary key,
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  of_id      uuid references public.ofs(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists entradas_idempotencia_tenant_idx on public.entradas_idempotencia (tenant_id);
create index if not exists entradas_idempotencia_of_idx on public.entradas_idempotencia (of_id);
alter table public.entradas_idempotencia enable row level security;

create policy entradas_idem_sel on public.entradas_idempotencia
  for select to authenticated using (tenant_id = (select private.auth_tenant_id()));
create policy entradas_idem_ins on public.entradas_idempotencia
  for insert to authenticated with check (tenant_id = (select private.auth_tenant_id()));
create policy entradas_idem_upd on public.entradas_idempotencia
  for update to authenticated
  using (tenant_id = (select private.auth_tenant_id()))
  with check (tenant_id = (select private.auth_tenant_id()));

drop function if exists public.of_criar_entrada(text, text, text, jsonb);

create function public.of_criar_entrada(
  p_numero text, p_observacao text, p_transportadora text, p_notas jsonb, p_chave uuid default null)
 returns uuid
 language plpgsql
 set search_path to ''
as $function$
declare
  v_tenant  uuid;
  v_user    uuid;
  v_of      uuid;
  v_nota    jsonb;
  v_nota_id uuid;
begin
  v_user := auth.uid();
  select tenant_id into v_tenant from public.perfis where user_id = v_user;
  if v_tenant is null then
    raise exception 'TENANT_NAO_ENCONTRADO';
  end if;

  if p_numero is null or length(trim(p_numero)) = 0 then
    raise exception 'OF_OBRIGATORIA';
  end if;

  if p_chave is not null then
    insert into public.entradas_idempotencia (chave, tenant_id)
      values (p_chave, v_tenant)
      on conflict (chave) do nothing;
    if not found then
      -- Ja processada: devolve a mesma OF em vez de gravar de novo.
      select of_id into v_of from public.entradas_idempotencia
        where chave = p_chave and tenant_id = v_tenant;
      if v_of is null then
        raise exception 'ENTRADA_DUPLICADA';
      end if;
      return v_of;
    end if;
  end if;

  select id into v_of
    from public.ofs
    where tenant_id = v_tenant and numero = trim(p_numero);

  if v_of is null then
    insert into public.ofs (tenant_id, numero, observacao, user_id)
      values (v_tenant, trim(p_numero), nullif(trim(coalesce(p_observacao, '')), ''), v_user)
      returning id into v_of;
  end if;

  for v_nota in select * from jsonb_array_elements(p_notas)
  loop
    insert into public.notas (of_id, tenant_id, tipo, numero, nf_palete, produto_id, quantidade_inicial, valor_unitario, fisico_quantidade, fisico_tipo, user_id)
    values (
      v_of,
      v_tenant,
      (v_nota->>'tipo'),
      nullif(trim(coalesce(v_nota->>'numero', '')), ''),
      nullif(trim(coalesce(v_nota->>'nf_palete', '')), ''),
      nullif(v_nota->>'produto_id', '')::uuid,
      (v_nota->>'quantidade_inicial')::numeric,
      coalesce(nullif(v_nota->>'valor_unitario', '')::numeric, 0),
      case when (v_nota->>'tipo') = 'palete' then nullif(v_nota->>'fisico_quantidade', '')::numeric end,
      case when (v_nota->>'tipo') = 'palete' then nullif(v_nota->>'fisico_tipo', '') end,
      v_user
    )
    returning id into v_nota_id;

    if (v_nota->>'tipo') = 'produto' then
      insert into public.movimentacoes
        (produto_id, tipo, quantidade, observacao, nota_fiscal, transportadora, user_id, tenant_id, nota_id)
      values (
        (v_nota->>'produto_id')::uuid,
        'entrada',
        (v_nota->>'quantidade_inicial')::numeric,
        nullif(trim(coalesce(v_nota->>'observacao', '')), ''),
        trim(p_numero),
        nullif(trim(coalesce(p_transportadora, '')), ''),
        v_user,
        v_tenant,
        v_nota_id
      );
    end if;
  end loop;

  if p_chave is not null then
    update public.entradas_idempotencia set of_id = v_of where chave = p_chave;
  end if;

  return v_of;
end;
$function$;

grant execute on function public.of_criar_entrada(text, text, text, jsonb, uuid) to anon, authenticated, service_role;
