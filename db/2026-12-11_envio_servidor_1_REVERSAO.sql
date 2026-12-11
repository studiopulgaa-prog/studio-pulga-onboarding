-- Reversão da ETAPA 1. Rode a reversão da ETAPA 2 antes, se ela tiver sido aplicada.
begin;
drop policy if exists "anon upload onboarding com ticket" on storage.objects;
drop function if exists public.sp_envio_criar(text, uuid, text, text, jsonb, text, jsonb);
drop function if exists public.sp_envio_tickets(text, uuid, text[]);
drop function if exists public._onb_ticket_ok(text);
drop table if exists public.onboarding_upload_tickets;
commit;
