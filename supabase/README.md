# Banco (Supabase)

- `migrations/`: copia das mudancas **ja aplicadas** no projeto Supabase, para
  ficarem versionadas junto com o codigo. As migrations anteriores (ate
  `of_funcoes_search_path`, jul/2026) existem so no historico do Supabase.
- `pendentes/`: SQL **revisado mas nao aplicado**, aguardando aprovacao. Depois
  de aplicar, mover o arquivo para `migrations/` com o timestamp da aplicacao.
