-- Script SOMENTE LEITURA para validacao pre-backfill da FASE 1 (multi-tenant).
-- Execute em ambiente de homologacao/producao antes de atribuir rede_id manualmente.

SELECT 'escolas_sem_rede' AS verificacao, count(*) AS total
FROM public.escolas
WHERE rede_id IS NULL
UNION ALL
SELECT 'usuarios_sem_rede', count(*)
FROM public.usuarios
WHERE rede_id IS NULL
UNION ALL
SELECT 'gestores_semec_sem_rede', count(*)
FROM public.usuarios
WHERE cargo = 'GESTOR_SEMEC' AND rede_id IS NULL
UNION ALL
SELECT 'calendarios_sem_rede', count(*)
FROM public.calendarios_letivos
WHERE rede_id IS NULL
UNION ALL
SELECT 'feriados_sem_rede', count(*)
FROM public.feriados_rede
WHERE rede_id IS NULL;

-- Listagem detalhada de escolas ainda sem rede vinculada
SELECT id, nome, distrito, inep, status
FROM public.escolas
WHERE rede_id IS NULL
ORDER BY nome;

-- Listagem de usuarios GESTOR_SEMEC ainda sem rede vinculada
SELECT id, email, nome_completo, cargo, escola_id, rede_id
FROM public.usuarios
WHERE cargo = 'GESTOR_SEMEC' AND rede_id IS NULL
ORDER BY nome_completo;
