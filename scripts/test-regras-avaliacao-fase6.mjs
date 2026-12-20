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
};

await db.exec(`
  INSERT INTO public.redes_ensino(id, nome, municipio, uf) VALUES
    ('${ids.redeA}', 'SEMEC A', 'Município A', 'PA'),
    ('${ids.redeB}', 'SEMEC B', 'Município B', 'MA');
  INSERT INTO auth.users(id, email, raw_app_meta_data) VALUES
    ('${ids.admin}', 'admin@test.local', '{"role":"ADMIN"}'),
    ('${ids.semecA}', 'semeca@test.local', '{"role":"GESTOR_SEMEC"}'),
    ('${ids.semecB}', 'semecb@test.local', '{"role":"GESTOR_SEMEC"}');
  INSERT INTO public.usuarios(id, email, nome_completo, cargo, rede_id) VALUES
    ('${ids.admin}', 'admin@test.local', 'Admin', 'ADMIN', NULL),
    ('${ids.semecA}', 'semeca@test.local', 'SEMEC A', 'GESTOR_SEMEC', '${ids.redeA}'),
    ('${ids.semecB}', 'semecb@test.local', 'SEMEC B', 'GESTOR_SEMEC', '${ids.redeB}')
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

// GESTOR_SEMEC A cria regra TRIMESTRAL / CONCEITO para a propria rede (versao 1 e versao 2)
await asUser(ids.semecA, 'GESTOR_SEMEC');
await db.exec(`
  INSERT INTO public.regras_avaliacao(
    id, rede_id, etapa_id, modalidade_id, tipo_periodo, tipo_avaliacao,
    limites_periodo, media_aprovacao, frequencia_minima, versao, ativa, aprovacao_por_ciclo
  ) VALUES
    ('REDE_A_FUND_I_V1', '${ids.redeA}', 'FUNDAMENTAL_I', 'REGULAR', 'TRIMESTRAL', 'NOTA', '{"1":30,"2":30,"3":40}'::jsonb, 60, 75, 1, false, false),
    ('REDE_A_FUND_I_V2', '${ids.redeA}', 'FUNDAMENTAL_I', 'REGULAR', 'TRIMESTRAL', 'CONCEITO', '{}'::jsonb, 0, 75, 2, true, true);
`);

// Nao pode criar regra global nem para rede B
await rejected(
  `INSERT INTO public.regras_avaliacao(id, rede_id, etapa_id, modalidade_id, tipo_periodo, tipo_avaliacao) VALUES ('FAKE_GLOBAL', NULL, 'MEDIO', 'REGULAR', 'BIMESTRAL', 'NOTA')`,
  /row-level security/,
);
await rejected(
  `INSERT INTO public.regras_avaliacao(id, rede_id, etapa_id, modalidade_id, tipo_periodo, tipo_avaliacao) VALUES ('FAKE_B', '${ids.redeB}', 'MEDIO', 'REGULAR', 'BIMESTRAL', 'NOTA')`,
  /row-level security/,
);

// GESTOR_SEMEC B ve globais, mas NAO ve regras da rede A
await asUser(ids.semecB, 'GESTOR_SEMEC');
const regrasB = (await db.query('SELECT id FROM public.regras_avaliacao')).rows.map((r) => r.id);
assert.ok(regrasB.includes('REGRA_FUNDAMENTAL_I'));
assert.ok(!regrasB.includes('REDE_A_FUND_I_V1'));
assert.ok(!regrasB.includes('REDE_A_FUND_I_V2'));

console.log('FASE 6 regras avaliacao PGlite checks PASSED.');
await db.close();
