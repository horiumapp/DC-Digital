import { PGlite } from '@electric-sql/pglite';
import { readdir, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
  CREATE ROLE supabase_auth_admin;
  CREATE SCHEMA auth; CREATE SCHEMA extensions;
  CREATE TABLE auth.users(id uuid PRIMARY KEY, email text, raw_app_meta_data jsonb DEFAULT '{}', raw_user_meta_data jsonb DEFAULT '{}');
  CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (auth.jwt()->>'sub')::uuid $$;
  CREATE FUNCTION auth.email() RETURNS text LANGUAGE sql STABLE AS $$ SELECT auth.jwt()->>'email' $$;
  CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT auth.jwt()->>'role' $$;
  GRANT USAGE ON SCHEMA auth,public TO anon,authenticated,service_role;
  CREATE FUNCTION extensions.digest(text,text) RETURNS bytea LANGUAGE sql IMMUTABLE AS $$ SELECT sha256(convert_to($1,'UTF8')) $$;
  CREATE FUNCTION public.digest(text,text) RETURNS bytea LANGUAGE sql IMMUTABLE AS $$ SELECT extensions.digest($1,$2) $$;
`);

for (const file of (await readdir('supabase/migrations')).filter((x) => x.endsWith('.sql')).sort()) {
  let sql = await readFile('supabase/migrations/' + file, 'utf8');
  sql = sql.replace(/CREATE EXTENSION IF NOT EXISTS pgcrypto(?: WITH SCHEMA extensions)?;/g, '');
  await db.exec(sql);
}

const ids = {
  redeA: 'aaaaaaaa-0000-0000-0000-000000000001',
  redeB: 'bbbbbbbb-0000-0000-0000-000000000002',
  admin: '00000000-0000-0000-0000-000000000001',
  gestorA: '00000000-0000-0000-0000-000000000011',
  gestorB: '00000000-0000-0000-0000-000000000021',
  escolaA: '10000000-0000-0000-0000-000000000001',
  escolaB: '10000000-0000-0000-0000-000000000002',
  turmaMulti: '20000000-0000-0000-0000-000000000001',
  aluno1: '40000000-0000-0000-0000-000000000001',
  aluno2: '40000000-0000-0000-0000-000000000002',
};

await db.exec(`
  INSERT INTO public.redes_ensino(id, nome, municipio, uf) VALUES
    ('${ids.redeA}', 'SEMEC A', 'Município A', 'PA'),
    ('${ids.redeB}', 'SEMEC B', 'Município B', 'MA');
  INSERT INTO public.escolas(id, nome, rede_id) VALUES
    ('${ids.escolaA}', 'Escola Campo A', '${ids.redeA}'),
    ('${ids.escolaB}', 'Escola B', '${ids.redeB}');
  INSERT INTO auth.users(id, email, raw_app_meta_data) VALUES
    ('${ids.admin}', 'admin@test.local', '{"role":"ADMIN"}'),
    ('${ids.gestorA}', 'gestora@test.local', '{"role":"GESTOR"}'),
    ('${ids.gestorB}', 'gestorb@test.local', '{"role":"GESTOR"}');
  INSERT INTO public.usuarios(id, email, nome_completo, cargo, escola_id, rede_id) VALUES
    ('${ids.admin}', 'admin@test.local', 'Admin', 'ADMIN', NULL, NULL),
    ('${ids.gestorA}', 'gestora@test.local', 'Gestor A', 'GESTOR', '${ids.escolaA}', '${ids.redeA}'),
    ('${ids.gestorB}', 'gestorb@test.local', 'Gestor B', 'GESTOR', '${ids.escolaB}', '${ids.redeB}')
  ON CONFLICT (id) DO UPDATE SET cargo = excluded.cargo, escola_id = excluded.escola_id, rede_id = excluded.rede_id;
`);

async function asUser(id, role) {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('request.jwt.claims',$1,false)", [
    JSON.stringify({ sub: id, role: 'authenticated', email: `${id}@test.local`, app_metadata: { role } }),
  ]);
  await db.exec('SET ROLE authenticated');
}

const rejected = async (sql, pattern) => {
  try {
    await db.exec(sql);
    assert.fail('Expected rejection: ' + sql);
  } catch (e) {
    if (e.code === 'ERR_ASSERTION') throw e;
    if (pattern) assert.match(e.message, pattern);
  }
};

// Gestor A cria turma multisseriada e vincula 1o, 2o e 3o anos
await asUser(ids.gestorA, 'GESTOR');
await db.exec(`
  INSERT INTO public.turmas(id, escola_id, nome, turno, ano_letivo, etapa_id, fase_id, modalidade_id, organizacao_turma, regime_multisseriado)
  VALUES ('${ids.turmaMulti}', '${ids.escolaA}', 'Multisseriada 1º ao 3º', 'Manhã', '2026', 'FUNDAMENTAL_I', 'FASE_FUND_INICIAIS', 'EDUCACAO_CAMPO', 'MULTISSERIADA', true);
  INSERT INTO public.turma_series_anos(turma_id, serie_ano_id) VALUES
    ('${ids.turmaMulti}', 'FUND_1'),
    ('${ids.turmaMulti}', 'FUND_2'),
    ('${ids.turmaMulti}', 'FUND_3');
  INSERT INTO public.alunos(id, escola_id, turma_id, nome, data_nascimento, nome_responsavel, telefone, endereco, serie_ano_id) VALUES
    ('${ids.aluno1}', '${ids.escolaA}', '${ids.turmaMulti}', 'Ana', '2019-02-01', 'Resp', '0', 'Rua', 'FUND_1'),
    ('${ids.aluno2}', '${ids.escolaA}', '${ids.turmaMulti}', 'Beto', '2017-03-01', 'Resp', '0', 'Rua', 'FUND_3');
`);

const seriesVinculadas = (await db.query(`SELECT serie_ano_id FROM public.turma_series_anos WHERE turma_id = '${ids.turmaMulti}' ORDER BY serie_ano_id`)).rows.map((r) => r.serie_ano_id);
assert.deepEqual(seriesVinculadas, ['FUND_1', 'FUND_2', 'FUND_3']);

// Gestor B nao ve nem altera series de turma da escola A
await asUser(ids.gestorB, 'GESTOR');
assert.equal((await db.query('SELECT count(*)::int c FROM public.turma_series_anos')).rows[0].c, 0);
await rejected(
  `INSERT INTO public.turma_series_anos(turma_id, serie_ano_id) VALUES ('${ids.turmaMulti}', 'FUND_4')`,
  /row-level security/,
);

console.log('FASE 5 turmas multisseriacao PGlite checks PASSED.');
await db.close();
