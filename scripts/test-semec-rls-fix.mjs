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
  semecA: '00000000-0000-0000-0000-000000000010',
  escolaA: '10000000-0000-0000-0000-000000000001',
  escolaB: '10000000-0000-0000-0000-000000000002',
  turmaA: '20000000-0000-0000-0000-000000000001',
  turmaB: '20000000-0000-0000-0000-000000000002',
  profA: '30000000-0000-0000-0000-000000000001',
  profB: '30000000-0000-0000-0000-000000000002',
};

await db.exec(`
  INSERT INTO public.redes_ensino(id, nome, municipio, uf) VALUES
    ('${ids.redeA}', 'SEMEC A', 'Município A', 'PA'),
    ('${ids.redeB}', 'SEMEC B', 'Município B', 'MA');
  INSERT INTO public.escolas(id, nome, rede_id) VALUES
    ('${ids.escolaA}', 'Escola A', '${ids.redeA}'),
    ('${ids.escolaB}', 'Escola B', '${ids.redeB}');
  INSERT INTO public.turmas(id, escola_id, nome, turno, ano_letivo) VALUES
    ('${ids.turmaA}', '${ids.escolaA}', '1º A', 'Manhã', '2026'),
    ('${ids.turmaB}', '${ids.escolaB}', '1º B', 'Manhã', '2026');
  INSERT INTO public.professores(id, nome, email, rede_id) VALUES
    ('${ids.profA}', 'Prof A', 'profa@test.local', '${ids.redeA}'),
    ('${ids.profB}', 'Prof B', 'profb@test.local', '${ids.redeB}');
  INSERT INTO public.professor_alocacoes(professor_id, escola_id, turno) VALUES
    ('${ids.profA}', '${ids.escolaA}', 'Manhã'),
    ('${ids.profB}', '${ids.escolaB}', 'Manhã');
  INSERT INTO public.professor_horarios(professor_id, turma_id, escola_id, dia_semana, tempo_ordem, componente) VALUES
    ('${ids.profA}', '${ids.turmaA}', '${ids.escolaA}', 1, 1, 'MAT'),
    ('${ids.profB}', '${ids.turmaB}', '${ids.escolaB}', 1, 1, 'MAT');
  INSERT INTO auth.users(id, email, raw_app_meta_data) VALUES
    ('${ids.semecA}', 'semeca@test.local', '{"role":"GESTOR_SEMEC"}');
  INSERT INTO public.usuarios(id, email, nome_completo, cargo, rede_id) VALUES
    ('${ids.semecA}', 'semeca@test.local', 'SEMEC A', 'GESTOR_SEMEC', '${ids.redeA}')
  ON CONFLICT (id) DO UPDATE SET cargo = excluded.cargo, rede_id = excluded.rede_id;
`);

await db.query("SELECT set_config('request.jwt.claims',$1,false)", [
  JSON.stringify({ sub: ids.semecA, role: 'authenticated', email: 'semeca@test.local', app_metadata: { role: 'GESTOR_SEMEC' } }),
]);
await db.exec('SET ROLE authenticated');

// GESTOR_SEMEC A ve SOMENTE professor, alocacao e horario da rede A
const profs = (await db.query('SELECT id FROM public.professores')).rows.map((r) => r.id);
assert.deepEqual(profs, [ids.profA]);
const alocs = (await db.query('SELECT escola_id FROM public.professor_alocacoes')).rows.map((r) => r.escola_id);
assert.deepEqual(alocs, [ids.escolaA]);
const hors = (await db.query('SELECT escola_id FROM public.professor_horarios')).rows.map((r) => r.escola_id);
assert.deepEqual(hors, [ids.escolaA]);

// Nao pode inserir professor na rede B
let blocked = false;
try {
  await db.exec(`INSERT INTO public.professores(nome, email, rede_id) VALUES ('Invasor', 'inv@test.local', '${ids.redeB}')`);
} catch (e) {
  assert.match(e.message, /row-level security|permission denied/);
  blocked = true;
}
assert.equal(blocked, true);

console.log('SEMEC RLS professores/alocacoes/horarios fix PASSED.');
await db.close();
