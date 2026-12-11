-- Reversão da ETAPA 2: devolve ao navegador a gravação direta (como estava antes de 11/12/2026).
begin;
grant select, insert, update, delete, truncate, references, trigger on public.onboarding_envios to anon, authenticated;
drop policy if exists "anon insere envio" on public.onboarding_envios;
create policy "anon insere envio" on public.onboarding_envios for insert to anon with check (true);
drop policy if exists "anon upload onboarding" on storage.objects;
create policy "anon upload onboarding" on storage.objects for insert to anon with check (bucket_id = 'onboarding');
commit;
