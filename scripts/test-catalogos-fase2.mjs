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
  try {
    await db.exec(sql);
  } catch (e) {
    console.error('Migration failed:', file, e.message);
    await db.close();
    process.exit(1);
  }
}

const adminId = '00000000-0000-0000-0000-000000000001';
const semecId = '00000000-0000-0000-0000-000000000010';
const redeA = 'aaaaaaaa-0000-0000-0000-000000000001';

await db.exec(`
  INSERT INTO public.redes_ensino(id, nome, municipio, uf) VALUES ('${redeA}', 'SEMEC A', 'Município A', 'PA');
  INSERT INTO auth.users(id, email, raw_app_meta_data) VALUES
    ('${adminId}', 'admin@test.local', '{"role":"ADMIN"}'),
    ('${semecId}', 'semec@test.local', '{"role":"GESTOR_SEMEC"}');
  INSERT INTO public.usuarios(id, email, nome_completo, cargo, rede_id) VALUES
    ('${adminId}', 'admin@test.local', 'Admin', 'ADMIN', NULL),
    ('${semecId}', 'semec@test.local', 'SEMEC', 'GESTOR_SEMEC', '${redeA}')
  ON CONFLICT (id) DO UPDATE SET cargo = excluded.cargo, rede_id = excluded.rede_id;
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

// 1. Verificar compatibilidade dos IDs legados e hierarquia de etapas
await asUser(semecId, 'GESTOR_SEMEC');
const etapas = (await db.query('SELECT id, etapa_pai_id FROM public.etapas_ensino')).rows;
const etapaById = Object.fromEntries(etapas.map((e) => [e.id, e]));
assert.equal(etapaById.CRECHE.etapa_pai_id, 'EDUCACAO_INFANTIL');
assert.equal(etapaById.PRE_ESCOLA.etapa_pai_id, 'EDUCACAO_INFANTIL');
assert.equal(etapaById.FUNDAMENTAL_I.etapa_pai_id, 'ENSINO_FUNDAMENTAL');
assert.equal(etapaById.FUNDAMENTAL_II.etapa_pai_id, 'ENSINO_FUNDAMENTAL');
assert.ok(etapaById.MEDIO);
assert.ok(etapaById.EJA_ETAPA);

// 2. Verificar fases e series/anos
const fases = (await db.query('SELECT id, etapa_id, codigo_legado FROM public.fases_ensino ORDER BY ordem')).rows;
assert.equal(fases.length, 7);

const series = (await db.query('SELECT id, etapa_id, fase_id FROM public.series_anos ORDER BY ordem')).rows;
assert.equal(series.length, 21);
assert.ok(series.some((s) => s.id === 'BERCARIO' && s.fase_id === 'FASE_CRECHE'));
assert.ok(series.some((s) => s.id === 'FUND_1' && s.fase_id === 'FASE_FUND_INICIAIS'));
assert.ok(series.some((s) => s.id === 'FUND_9' && s.fase_id === 'FASE_FUND_FINAIS'));
assert.ok(series.some((s) => s.id === 'MEDIO_3' && s.fase_id === 'FASE_MEDIO'));
assert.ok(series.some((s) => s.id === 'EJA_1_ETAPA' && s.etapa_id === 'EJA_ETAPA'));

// 3. Verificar modalidades (incluindo EDUCACAO_ESPECIAL separada de AEE)
const modalidades = (await db.query('SELECT id, nome FROM public.modalidades_ensino ORDER BY ordem')).rows;
assert.equal(modalidades.length, 8);
const esp = modalidades.find((m) => m.id === 'EDUCACAO_ESPECIAL');
assert.equal(esp.nome, 'Educação Especial');
assert.ok(modalidades.some((m) => m.id === 'EDUCACAO_INDIGENA'));
assert.ok(modalidades.some((m) => m.id === 'EDUCACAO_QUILOMBOLA'));
assert.ok(modalidades.some((m) => m.id === 'EDUCACAO_PROFISSIONAL'));
assert.ok(modalidades.some((m) => m.id === 'EAD'));

// 4. GESTOR_SEMEC nao pode alterar fases_ensino nem series_anos globais
await rejected(`INSERT INTO public.fases_ensino(id, etapa_id, nome) VALUES ('FASE_FAKE', 'MEDIO', 'Fake')`, /row-level security/);
await rejected(`INSERT INTO public.series_anos(id, etapa_id, fase_id, nome) VALUES ('SERIE_FAKE', 'MEDIO', 'FASE_MEDIO', 'Fake')`, /row-level security/);

// 5. ADMIN pode criar/editar fases e series globais
await asUser(adminId, 'ADMIN');
await db.exec(`INSERT INTO public.fases_ensino(id, etapa_id, nome, ordem) VALUES ('FASE_EJA_MEDIO', 'EJA_ETAPA', 'EJA Ensino Médio', 8)`);
await db.exec(`INSERT INTO public.series_anos(id, etapa_id, fase_id, nome, ordem) VALUES ('EJA_MEDIO_1', 'EJA_ETAPA', 'FASE_EJA_MEDIO', '1ª Etapa EJA Médio', 40)`);

console.log('FASE 2 catalogos PGlite checks PASSED.');
await db.close();
