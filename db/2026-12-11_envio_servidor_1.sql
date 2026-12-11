-- Formulário de onboarding: envio pelo servidor — ETAPA 1 de 2 (só ADIÇÕES; o site atual continua funcionando igual)
-- Rodar ANTES de publicar o código novo. Depois de publicado, rodar a ETAPA 2 (2026-12-11_envio_servidor_2.sql).
-- Cria:
--   • onboarding_upload_tickets: caminhos de imagem liberados pelo servidor para UM envio (valem 1 hora). RLS, sem acesso do navegador.
--   • _onb_ticket_ok(caminho): usada pela regra do Storage (só diz sim/não para um caminho; não lista nada).
--   • sp_envio_tickets(segredo, id, caminhos): o servidor libera até 4 caminhos "<id>/<n>-<arquivo>" para o envio.
--   • sp_envio_criar(segredo, id, empresa, nicho, respostas, doc_html, imagens): o servidor grava o envio (confere tamanhos
--     e se cada imagem é de um caminho liberado para este envio). Repetir o mesmo id não duplica nem dá erro.
--   • Regra nova no Storage: upload no bucket "onboarding" só em caminho liberado (convive com a regra antiga até a etapa 2).
-- As duas funções sp_* exigem o mesmo segredo das que já existem (sp_check / sync_secret), igual a sp_envio_get.
-- Reversão: 2026-12-11_envio_servidor_1_REVERSAO.sql
begin;

create table if not exists public.onboarding_upload_tickets (
  path text primary key check (path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[1-4]-[A-Za-z0-9._-]{1,120}$'),
  envio_id uuid not null,
  criado_em timestamptz not null default now(),
  expira_em timestamptz not null default now() + interval '1 hour'
);
create index if not exists onboarding_upload_tickets_envio_idx on public.onboarding_upload_tickets (envio_id);
alter table public.onboarding_upload_tickets enable row level security;
revoke all on public.onboarding_upload_tickets from anon, authenticated;

create or replace function public._onb_ticket_ok(p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.onboarding_upload_tickets t where t.path = p_path and t.expira_em > now());
$$;
revoke all on function public._onb_ticket_ok(text) from public;
grant execute on function public._onb_ticket_ok(text) to anon, authenticated;   -- a regra do Storage roda como anon

create or replace function public.sp_envio_tickets(p_secret text, p_id uuid, p_paths text[]) returns integer
language plpgsql security definer set search_path = public as $$
declare p text; n int := 0;
begin
  perform sp_check(p_secret);
  if p_id is null or coalesce(array_length(p_paths, 1), 0) = 0 then return 0; end if;
  if array_length(p_paths, 1) > 4 then raise exception 'no maximo 4 imagens'; end if;
  delete from public.onboarding_upload_tickets where expira_em < now() - interval '1 day';
  foreach p in array p_paths loop
    if p is null or left(p, 37) <> p_id::text || '/' then raise exception 'caminho invalido'; end if;
    insert into public.onboarding_upload_tickets (path, envio_id) values (p, p_id) on conflict (path) do nothing;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.sp_envio_criar(p_secret text, p_id uuid, p_empresa text, p_nicho text, p_respostas jsonb, p_doc_html text, p_imagens jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
declare im jsonb;
begin
  perform sp_check(p_secret);
  if p_id is null then raise exception 'id'; end if;
  if exists (select 1 from public.onboarding_envios where id = p_id) then return true; end if;   -- repetição do mesmo envio (rede caiu na resposta)
  if char_length(coalesce(p_empresa, '')) > 200 or char_length(coalesce(p_nicho, '')) > 100 then raise exception 'texto longo demais'; end if;
  if jsonb_typeof(coalesce(p_respostas, '{}'::jsonb)) <> 'object' or pg_column_size(p_respostas) > 1048576 then raise exception 'respostas'; end if;
  if octet_length(coalesce(p_doc_html, '')) > 3145728 then raise exception 'documento grande demais'; end if;
  if jsonb_typeof(coalesce(p_imagens, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_imagens, '[]'::jsonb)) > 4 then raise exception 'imagens'; end if;
  for im in select * from jsonb_array_elements(coalesce(p_imagens, '[]'::jsonb)) loop
    if not exists (select 1 from public.onboarding_upload_tickets t where t.path = im->>'path' and t.envio_id = p_id) then
      raise exception 'imagem sem liberacao';
    end if;
  end loop;
  insert into public.onboarding_envios (id, empresa, nicho, respostas, doc_html, imagens)
  values (p_id, coalesce(nullif(p_empresa, ''), 'Cliente'), p_nicho, coalesce(p_respostas, '{}'::jsonb), p_doc_html, coalesce(p_imagens, '[]'::jsonb))
  on conflict (id) do nothing;
  delete from public.onboarding_upload_tickets where envio_id = p_id;
  return true;
end $$;

revoke all on function public.sp_envio_tickets(text, uuid, text[]) from public;
revoke all on function public.sp_envio_criar(text, uuid, text, text, jsonb, text, jsonb) from public;
grant execute on function public.sp_envio_tickets(text, uuid, text[]) to anon, authenticated;            -- protegidas pelo segredo,
grant execute on function public.sp_envio_criar(text, uuid, text, text, jsonb, text, jsonb) to anon, authenticated; -- como as sp_* que já existem

drop policy if exists "anon upload onboarding com ticket" on storage.objects;
create policy "anon upload onboarding com ticket" on storage.objects for insert to anon
  with check (bucket_id = 'onboarding' and public._onb_ticket_ok(name));

commit;
