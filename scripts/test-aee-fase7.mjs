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
  turmaA: '20000000-0000-0000-0000-000000000001',
  alunoA: '40000000-0000-0000-0000-000000000001',
  aeeId: '60000000-0000-0000-0000-000000000001',
};

await db.exec(`
  INSERT INTO public.redes_ensino(id, nome, municipio, uf) VALUES
    ('${ids.redeA}', 'SEMEC A', 'Município A', 'PA'),
    ('${ids.redeB}', 'SEMEC B', 'Município B', 'MA');
  INSERT INTO public.escolas(id, nome, rede_id) VALUES
    ('${ids.escolaA}', 'Escola A', '${ids.redeA}'),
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
  INSERT INTO public.turmas(id, escola_id, nome, turno, ano_letivo) VALUES
    ('${ids.turmaA}', '${ids.escolaA}', '1º Ano A', 'Manhã', '2026');
  INSERT INTO public.alunos(id, escola_id, turma_id, nome, data_nascimento, nome_responsavel, telefone, endereco) VALUES
    ('${ids.alunoA}', '${ids.escolaA}', '${ids.turmaA}', 'Aluno AEE', '2016-01-01', 'Resp', '0', 'Rua');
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

// Gestor A registra AEE e trigger sincroniza alunos.aee_ativo = true
await asUser(ids.gestorA, 'GESTOR');
await db.exec(`
  INSERT INTO public.atendimentos_educacionais(
    id, aluno_id, escola_id, escola_atendimento_id, tipo_atendimento, sala_recursos, data_inicio
  ) VALUES (
    '${ids.aeeId}', '${ids.alunoA}', '${ids.escolaA}', '${ids.escolaA}', 'AEE', 'SRM 01', '2026-03-01'
  );
`);
await db.exec('RESET ROLE');
assert.equal((await db.query(`SELECT aee_ativo FROM public.alunos WHERE id = '${ids.alunoA}'`)).rows[0].aee_ativo, true);

// Gestor B nao ve AEE da escola A
await asUser(ids.gestorB, 'GESTOR');
assert.equal((await db.query('SELECT count(*)::int c FROM public.atendimentos_educacionais')).rows[0].c, 0);

// Nao permite vincular escola de atendimento de outra rede
await asUser(ids.admin, 'ADMIN');
await rejected(
  `INSERT INTO public.atendimentos_educacionais(aluno_id, escola_id, escola_atendimento_id) VALUES ('${ids.alunoA}', '${ids.escolaA}', '${ids.escolaB}')`,
  /mesma rede/,
);

// Encerrar atendimento atualiza alunos.aee_ativo = false
await asUser(ids.gestorA, 'GESTOR');
await db.exec(`UPDATE public.atendimentos_educacionais SET ativo = false, data_encerramento = '2026-12-01' WHERE id = '${ids.aeeId}'`);
await db.exec('RESET ROLE');
assert.equal((await db.query(`SELECT aee_ativo FROM public.alunos WHERE id = '${ids.alunoA}'`)).rows[0].aee_ativo, false);

console.log('FASE 7 AEE PGlite checks PASSED.');
await db.close();
