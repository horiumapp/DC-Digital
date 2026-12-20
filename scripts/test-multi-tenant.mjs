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

const ids = {
  redeA: 'aaaaaaaa-0000-0000-0000-000000000001',
  redeB: 'bbbbbbbb-0000-0000-0000-000000000002',
  admin: '00000000-0000-0000-0000-000000000001',
  semecA: '00000000-0000-0000-0000-000000000010',
  semecB: '00000000-0000-0000-0000-000000000020',
  gestorA: '00000000-0000-0000-0000-000000000011',
  escolaA: '10000000-0000-0000-0000-000000000001',
  escolaB: '10000000-0000-0000-0000-000000000002',
  escolaLegacy: '10000000-0000-0000-0000-000000000003',
  turmaA: '20000000-0000-0000-0000-000000000001',
  turmaB: '20000000-0000-0000-0000-000000000002',
  alunoA: '40000000-0000-0000-0000-000000000001',
  alunoB: '40000000-0000-0000-0000-000000000002',
  calA: '50000000-0000-0000-0000-000000000001',
  calB: '50000000-0000-0000-0000-000000000002',
};

async function asUser(id, roleName, dbRole = 'authenticated') {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('request.jwt.claims',$1,false)", [
    JSON.stringify({ sub: id, role: 'authenticated', email: `${id}@test.local`, app_metadata: { role: roleName } }),
  ]);
  if (dbRole) await db.exec('SET ROLE ' + dbRole);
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

await db.exec(`
  INSERT INTO public.redes_ensino(id, nome, municipio, uf, codigo_ibge) VALUES
    ('${ids.redeA}', 'SEMEC Município A', 'Município A', 'PA', '1500001'),
    ('${ids.redeB}', 'SEMEC Município B', 'Município B', 'MA', '2100001');

  INSERT INTO public.escolas(id, nome, rede_id) VALUES
    ('${ids.escolaA}', 'Escola A', '${ids.redeA}'),
    ('${ids.escolaB}', 'Escola B', '${ids.redeB}'),
    ('${ids.escolaLegacy}', 'Escola Legada', NULL);

  INSERT INTO auth.users(id, email, raw_app_meta_data) VALUES
    ('${ids.admin}', 'admin@test.local', '{"role":"ADMIN"}'),
    ('${ids.semecA}', 'semeca@test.local', '{"role":"GESTOR_SEMEC"}'),
    ('${ids.semecB}', 'semecb@test.local', '{"role":"GESTOR_SEMEC"}'),
    ('${ids.gestorA}', 'gestora@test.local', '{"role":"GESTOR"}');

  INSERT INTO public.usuarios(id, email, nome_completo, cargo, escola_id, rede_id) VALUES
    ('${ids.admin}', 'admin@test.local', 'Admin Global', 'ADMIN', NULL, NULL),
    ('${ids.semecA}', 'semeca@test.local', 'SEMEC A', 'GESTOR_SEMEC', NULL, '${ids.redeA}'),
    ('${ids.semecB}', 'semecb@test.local', 'SEMEC B', 'GESTOR_SEMEC', NULL, '${ids.redeB}'),
    ('${ids.gestorA}', 'gestora@test.local', 'Gestor A', 'GESTOR', '${ids.escolaA}', '${ids.redeA}')
  ON CONFLICT (id) DO UPDATE SET
    cargo = excluded.cargo,
    escola_id = excluded.escola_id,
    rede_id = excluded.rede_id;

  INSERT INTO public.turmas(id, escola_id, nome, turno, ano_letivo) VALUES
    ('${ids.turmaA}', '${ids.escolaA}', '1º Ano A', 'Manhã', '2026'),
    ('${ids.turmaB}', '${ids.escolaB}', '1º Ano B', 'Manhã', '2026');

  INSERT INTO public.alunos(id, escola_id, turma_id, nome, data_nascimento, nome_responsavel, telefone, endereco, cpf) VALUES
    ('${ids.alunoA}', '${ids.escolaA}', '${ids.turmaA}', 'Aluno A', '2016-01-01', 'Resp A', '0', 'Rua A', '11111111111'),
    ('${ids.alunoB}', '${ids.escolaB}', '${ids.turmaB}', 'Aluno B', '2016-01-01', 'Resp B', '0', 'Rua B', '22222222222');

  INSERT INTO public.calendarios_letivos(id, nome, ano_letivo, rede_id) VALUES
    ('${ids.calA}', 'Calendário Rede A', '2026', '${ids.redeA}'),
    ('${ids.calB}', 'Calendário Rede B', '2026', '${ids.redeB}');
`);

// 1. ADMIN vê todas as redes e escolas (incluindo legada sem rede_id)
await asUser(ids.admin, 'ADMIN');
assert.equal((await db.query('SELECT count(*)::int c FROM public.redes_ensino')).rows[0].c, 2);
assert.equal((await db.query('SELECT count(*)::int c FROM public.escolas')).rows[0].c, 3);
assert.equal((await db.query('SELECT public.p_pode_configurar_pedagogia($1) AS ok', [ids.redeA])).rows[0].ok, true);
assert.equal((await db.query('SELECT public.p_pode_configurar_pedagogia($1) AS ok', [ids.redeB])).rows[0].ok, true);

// 2. GESTOR_SEMEC A vê SOMENTE a própria rede e escolas da rede A
await asUser(ids.semecA, 'GESTOR_SEMEC');
assert.equal((await db.query('SELECT get_user_rede_id() AS r')).rows[0].r, ids.redeA);
assert.equal((await db.query('SELECT count(*)::int c FROM public.redes_ensino')).rows[0].c, 1);
assert.equal((await db.query('SELECT id FROM public.redes_ensino')).rows[0].id, ids.redeA);
assert.equal((await db.query('SELECT public.p_escola_permitida($1) AS ok', [ids.escolaA])).rows[0].ok, true);
assert.equal((await db.query('SELECT public.p_escola_permitida($1) AS ok', [ids.escolaB])).rows[0].ok, false);
assert.equal((await db.query('SELECT public.p_escola_permitida($1) AS ok', [ids.escolaLegacy])).rows[0].ok, false);
assert.equal((await db.query('SELECT public.p_pode_configurar_pedagogia($1) AS ok', [ids.redeA])).rows[0].ok, true);
assert.equal((await db.query('SELECT public.p_pode_configurar_pedagogia($1) AS ok', [ids.redeB])).rows[0].ok, false);
assert.equal((await db.query('SELECT public.p_usuario_rede_permitida($1) AS ok', [ids.redeB])).rows[0].ok, false);

// GESTOR_SEMEC A NÃO pode criar rede nem editar catálogo global
await rejected(`INSERT INTO public.redes_ensino(nome, municipio, uf) VALUES ('Rede Fake', 'X', 'PA')`, /row-level security/);
await rejected(`INSERT INTO public.etapas_ensino(id, nome, ordem) VALUES ('FAKE', 'Etapa Fake', 99)`, /row-level security/);
await rejected(`INSERT INTO public.modalidades_ensino(id, nome) VALUES ('FAKE_MOD', 'Modalidade Fake')`, /row-level security/);
await rejected(`INSERT INTO public.regras_avaliacao(id, etapa_id, modalidade_id, tipo_periodo, tipo_avaliacao) VALUES ('FAKE_REG', 'CRECHE', 'EJA', 'ANUAL', 'PARECER')`, /row-level security/);

// GESTOR_SEMEC A NÃO pode inserir escola na rede B nem sem rede
await rejected(`INSERT INTO public.escolas(nome, rede_id) VALUES ('Invasora B', '${ids.redeB}')`, /row-level security/);
await rejected(`INSERT INTO public.escolas(nome, rede_id) VALUES ('Sem Rede', NULL)`, /row-level security/);
// Mas PODE inserir escola na própria rede A
await db.exec(`INSERT INTO public.escolas(nome, rede_id) VALUES ('Nova Escola A', '${ids.redeA}')`);

// GESTOR_SEMEC A vê calendário da rede A e globais, mas NÃO da rede B
const calsA = (await db.query('SELECT id FROM public.calendarios_letivos')).rows.map((r) => r.id);
assert.ok(calsA.includes(ids.calA));
assert.ok(!calsA.includes(ids.calB));

// GESTOR_SEMEC A NÃO pode criar feriado na rede B, mas PODE na rede A
await rejected(`INSERT INTO public.feriados_rede(data, nome, rede_id) VALUES ('2026-11-20', 'Feriado B', '${ids.redeB}')`, /row-level security/);
await db.exec(`INSERT INTO public.feriados_rede(data, nome, rede_id) VALUES ('2026-11-20', 'Feriado A', '${ids.redeA}')`);

// GESTOR_SEMEC B vê feriado da rede B? Não vê feriado da rede A!
await asUser(ids.semecB, 'GESTOR_SEMEC');
const feriadosB = (await db.query('SELECT nome FROM public.feriados_rede')).rows.map((r) => r.nome);
assert.ok(!feriadosB.includes('Feriado A'));

// GESTOR_SEMEC NÃO pode inserir parecer_descritivo diretamente
await asUser(ids.semecA, 'GESTOR_SEMEC');
await rejected(
  `INSERT INTO public.pareceres_descritivos(turma_id, aluno_id, periodo, texto_parecer) VALUES ('${ids.turmaA}', '${ids.alunoA}', '1. BIMESTRE', 'Tentativa SEMEC')`,
  /row-level security/,
);

// 3. GESTOR da escola A resolve get_user_rede_id() = redeA e não pode configurar pedagogia
await asUser(ids.gestorA, 'GESTOR');
assert.equal((await db.query('SELECT get_user_rede_id() AS r')).rows[0].r, ids.redeA);
assert.equal((await db.query('SELECT public.p_pode_configurar_pedagogia($1) AS ok', [ids.redeA])).rows[0].ok, false);

// 4. Script de validacao somente leitura executa sem erro
await db.exec('RESET ROLE');
const valSql = await readFile('supabase/scripts/validar_multi_tenant_fase1.sql', 'utf8');
await db.exec(valSql);

console.log('FASE 1 multi-tenant PGlite checks PASSED.');
await db.close();
