-- JA APLICADA no projeto Supabase em 2026-12-11 (copia para versionamento).
--
-- Nota de palete criada a partir do historico: o CHEP e o fisico sao palpites
-- do padrao (22 -> 16 CHEP, 24 -> 24 CHEP) e precisam ser conferidos.
alter table public.notas
  add column if not exists conferir boolean not null default false;

comment on column public.notas.conferir is 'Nota de palete importada do historico, ainda nao conferida pelo usuario.';
