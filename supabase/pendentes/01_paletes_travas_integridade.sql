-- PENDENTE: NAO APLICADA. Precisa da aprovacao do dono do projeto.
-- (O bloqueio de seguranca do Claude Code nao deixou aplicar no banco de
-- producao sem a pessoa presente.)
--
-- So acrescenta travas: nao altera nem apaga nenhum dado. Os dados atuais ja
-- obedecem a todas (conferido em 2026-12-11: 0 NF de palete repetida na mesma
-- OF, 0 saldo negativo, 0 nota de palete com CHEP > 0 sem NF).
--
-- O app ja faz essas checagens no servidor; aqui elas ficam garantidas tambem
-- no banco (inclusive contra duas pessoas mexendo ao mesmo tempo).

-- 1) A mesma NF de palete nao entra duas vezes na mesma OF. Entre OFs diferentes
--    nao trava: fornecedores diferentes podem emitir o mesmo numero de NF.
create unique index if not exists notas_palete_of_nf_uidx
  on public.notas (of_id, numero) where tipo = 'palete' and numero is not null;

-- 2) CHEP > 0 exige o numero da NF de palete. Sem NF so existe o registro do
--    fisico (chegou so PBR, sem nota), que nao gera saldo.
alter table public.notas
  add constraint notas_palete_chep_exige_nf
  check (tipo <> 'palete' or numero is not null or quantidade_inicial = 0);

-- 3) A quantidade da nota nunca fica abaixo do que ja teve saida (saldo
--    negativo). O of_registrar_saida trava a linha da nota com FOR UPDATE, entao
--    esta checagem e uma baixa nao correm em paralelo.
create or replace function public.notas_qtd_nao_abaixo_baixado()
returns trigger
language plpgsql
set search_path to ''
as $$
declare v_baixado numeric;
begin
  select coalesce(sum(b.quantidade), 0) into v_baixado
    from public.nota_baixas b where b.nota_id = new.id;
  if new.quantidade_inicial < v_baixado then
    raise exception 'QTD_ABAIXO_BAIXADO:%', v_baixado;
  end if;
  return new;
end;
$$;

create trigger notas_qtd_nao_abaixo_baixado
  before update of quantidade_inicial on public.notas
  for each row
  when (new.quantidade_inicial is distinct from old.quantidade_inicial)
  execute function public.notas_qtd_nao_abaixo_baixado();
