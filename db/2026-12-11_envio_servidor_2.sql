-- Formulário de onboarding: envio pelo servidor — ETAPA 2 de 2 (FECHA as permissões antigas do navegador)
-- Rodar SÓ DEPOIS de publicado o código novo (o site antigo grava direto e pararia de enviar).
-- Muda:
--   • onboarding_envios: remove a regra "anon insere envio" e tira TODAS as permissões de anon e authenticated.
--     A tabela passa a ser gravada só por sp_envio_criar (servidor) e lida só pelas sp_* do painel (como já é hoje).
--   • Storage, bucket "onboarding": remove a regra "anon upload onboarding" (qualquer caminho). Fica só a da etapa 1
--     (caminho liberado pelo servidor para um envio, por 1 hora).
-- Não muda: leitura pública das imagens do bucket (o painel e o Drive usam), funções sp_* existentes, envios já gravados.
-- Reversão: 2026-12-11_envio_servidor_2_REVERSAO.sql
begin;
drop policy if exists "anon insere envio" on public.onboarding_envios;
revoke all on public.onboarding_envios from anon, authenticated;
drop policy if exists "anon upload onboarding" on storage.objects;
commit;
