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
  semecA: '00000000-0000-0000-0000-000000000010',
  semecB: '00000000-0000-0000-0000-000000000020',
  gestorA: '00000000-0000-0000-0000-000000000011',
  escolaA: '10000000-0000-0000-0000-000000000001',
};

await db.exec(`
  INSERT INTO public.redes_ensino(id, nome, municipio, uf) VALUES
    ('${ids.redeA}', 'SEMEC A', 'Município A', 'PA'),
    ('${ids.redeB}', 'SEMEC B', 'Município B', 'MA');
  INSERT INTO public.escolas(id, nome, rede_id) VALUES
    ('${ids.escolaA}', 'Escola A', '${ids.redeA}');
  INSERT INTO auth.users(id, email, raw_app_meta_data) VALUES
    ('${ids.admin}', 'admin@test.local', '{"role":"ADMIN"}'),
    ('${ids.semecA}', 'semeca@test.local', '{"role":"GESTOR_SEMEC"}'),
    ('${ids.semecB}', 'semecb@test.local', '{"role":"GESTOR_SEMEC"}'),
    ('${ids.gestorA}', 'gestora@test.local', '{"role":"GESTOR"}');
  INSERT INTO public.usuarios(id, email, nome_completo, cargo, escola_id, rede_id) VALUES
    ('${ids.admin}', 'admin@test.local', 'Admin', 'ADMIN', NULL, NULL),
    ('${ids.semecA}', 'semeca@test.local', 'SEMEC A', 'GESTOR_SEMEC', NULL, '${ids.redeA}'),
    ('${ids.semecB}', 'semecb@test.local', 'SEMEC B', 'GESTOR_SEMEC', NULL, '${ids.redeB}'),
    ('${ids.gestorA}', 'gestora@test.local', 'Gestor A', 'GESTOR', '${ids.escolaA}', '${ids.redeA}')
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

// GESTOR_SEMEC A configura somente sua própria rede
await asUser(ids.semecA, 'GESTOR_SEMEC');
await db.exec(`INSERT INTO public.rede_etapas_ensino(rede_id, etapa_id, habilitada, ordem) VALUES ('${ids.redeA}', 'EDUCACAO_INFANTIL', true, 1)`);
await db.exec(`INSERT INTO public.rede_modalidades_ensino(rede_id, modalidade_id, habilitada) VALUES ('${ids.redeA}', 'EDUCACAO_INDIGENA', true)`);

// GESTOR_SEMEC A NÃO pode configurar a rede B
await rejected(`INSERT INTO public.rede_etapas_ensino(rede_id, etapa_id, habilitada) VALUES ('${ids.redeB}', 'MEDIO', true)`, /row-level security/);
await rejected(`INSERT INTO public.rede_modalidades_ensino(rede_id, modalidade_id, habilitada) VALUES ('${ids.redeB}', 'EAD', true)`, /row-level security/);

// GESTOR_SEMEC B NÃO vê configurações da rede A
await asUser(ids.semecB, 'GESTOR_SEMEC');
assert.equal((await db.query('SELECT count(*)::int c FROM public.rede_etapas_ensino')).rows[0].c, 0);
assert.equal((await db.query('SELECT count(*)::int c FROM public.rede_modalidades_ensino')).rows[0].c, 0);

// GESTOR da escola A pode LER a configuração da rede A, mas NÃO alterar
await asUser(ids.gestorA, 'GESTOR');
assert.equal((await db.query('SELECT count(*)::int c FROM public.rede_etapas_ensino')).rows[0].c, 1);
await rejected(`INSERT INTO public.rede_modalidades_ensino(rede_id, modalidade_id, habilitada) VALUES ('${ids.redeA}', 'EJA', true)`, /row-level security/);

// ADMIN vê e configura ambas as redes
await asUser(ids.admin, 'ADMIN');
await db.exec(`INSERT INTO public.rede_etapas_ensino(rede_id, etapa_id, habilitada, ordem) VALUES ('${ids.redeB}', 'ENSINO_FUNDAMENTAL', true, 1)`);
assert.equal((await db.query('SELECT count(*)::int c FROM public.rede_etapas_ensino')).rows[0].c, 2);

console.log('FASE 3 rede pedagogia PGlite checks PASSED.');
await db.close();
