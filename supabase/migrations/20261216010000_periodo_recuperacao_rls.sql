-- Permite que GESTOR e SECRETARIO configurem as datas de RECUPERAÇÃO da própria escola

DROP POLICY IF EXISTS calendario_recuperacao_escola ON public.periodos_letivos;

CREATE POLICY calendario_recuperacao_escola
  ON public.periodos_letivos
  FOR ALL
  TO authenticated
  USING (
    periodo = 'RECUPERAÇÃO'
    AND public.get_user_role() IN ('GESTOR', 'SECRETARIO')
    AND escola_id IS NOT NULL
    AND escola_id = public.get_user_escola_id()
  )
  WITH CHECK (
    periodo = 'RECUPERAÇÃO'
    AND public.get_user_role() IN ('GESTOR', 'SECRETARIO')
    AND escola_id IS NOT NULL
    AND escola_id = public.get_user_escola_id()
  );
