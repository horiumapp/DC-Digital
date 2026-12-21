-- Concede SELECT na coluna rede_id de professores para authenticated
-- (necessário para consultas multi-tenant sem expor coluna sensível cpf).
GRANT SELECT (rede_id) ON public.professores TO authenticated;
