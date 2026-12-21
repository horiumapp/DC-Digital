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
  secOrigem: '00000000-0000-0000-0000-000000000011',
  secDestino: '00000000-0000-0000-0000-000000000012',
  semecB: '00000000-0000-0000-0000-000000000013',
  escolaOrigem: '10000000-0000-0000-0000-000000000001',
  escolaDestino: '10000000-0000-0000-0000-000000000002',
  escolaRedeB: '10000000-0000-0000-0000-000000000003',
  turmaOrigem: '20000000-0000-0000-0000-000000000001',
  turmaDestino: '20000000-0000-0000-0000-000000000002',
  turmaRedeB: '20000000-0000-0000-0000-000000000003',
  aluno: '40000000-0000-0000-0000-000000000001',
  avOrigem: 9001,
  avDestino: 9002,
};

const asUser = async (sub, email, role) => {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('request.jwt.claims',$1,false)", [
    JSON.stringify({ sub, role: 'authenticated', email, app_metadata: { role } }),
  ]);
  await db.exec('SET ROLE authenticated');
};

await db.exec(`
  INSERT INTO public.redes_ensino(id, nome, municipio, uf) VALUES
    ('${ids.redeA}', 'SEMED LÁBREA', 'Lábrea', 'AM'),
    ('${ids.redeB}', 'SEMED OUTRA', 'Outro Município', 'PA');
  INSERT INTO public.escolas(id, nome, rede_id) VALUES
    ('${ids.escolaOrigem}', 'Francisca Mendes', '${ids.redeA}'),
    ('${ids.escolaDestino}', 'Centro Esperança de Lábrea', '${ids.redeA}'),
    ('${ids.escolaRedeB}', 'Escola Outra Rede', '${ids.redeB}');
  INSERT INTO public.turmas(id, escola_id, nome, turno, ano_letivo) VALUES
    ('${ids.turmaOrigem}', '${ids.escolaOrigem}', '1º Ano A', 'Tarde', '2026'),
    ('${ids.turmaDestino}', '${ids.escolaDestino}', '1º Ano B', 'Manhã', '2026'),
    ('${ids.turmaRedeB}', '${ids.escolaRedeB}', '1º Ano C', 'Manhã', '2026');
  INSERT INTO public.alunos(id, nome, matricula, data_nascimento, nome_responsavel, telefone, endereco, escola_id, turma_id, status) VALUES
    ('${ids.aluno}', 'Maria Silva', '2026/0000001', '2019-05-10', 'Ana Silva', '97999990000', 'Rua Teste, 10', '${ids.escolaOrigem}', '${ids.turmaOrigem}', 'Ativo');
  INSERT INTO public.avaliacoes(id, turma_id, disciplina, bimestre, tipo, valor_maximo, data) VALUES
    (${ids.avOrigem}, '${ids.turmaOrigem}', 'Matemática', '1º', 'PROVA', 10, '2026-03-10');
  INSERT INTO public.notas(avaliacao_id, aluno_id, valor) VALUES
    (${ids.avOrigem}, '${ids.aluno}', 8.5);
  INSERT INTO public.frequencias(turma_id, aluno_id, data, tempo, disciplina, status, participacao) VALUES
    ('${ids.turmaOrigem}', '${ids.aluno}', '2026-03-10', '1º Tempo', 'Matemática', 'P', 'Presencial');

  INSERT INTO auth.users(id, email, raw_app_meta_data) VALUES
    ('${ids.secOrigem}', 'sec.origem@test.local', '{"role":"SECRETARIO"}'),
    ('${ids.secDestino}', 'sec.destino@test.local', '{"role":"SECRETARIO"}'),
    ('${ids.semecB}', 'semec.b@test.local', '{"role":"GESTOR_SEMEC"}');
  INSERT INTO public.usuarios(id, email, nome_completo, cargo, escola_id, rede_id) VALUES
    ('${ids.secOrigem}', 'sec.origem@test.local', 'Sec Origem', 'SECRETARIO', '${ids.escolaOrigem}', '${ids.redeA}'),
    ('${ids.secDestino}', 'sec.destino@test.local', 'Sec Destino', 'SECRETARIO', '${ids.escolaDestino}', '${ids.redeA}'),
    ('${ids.semecB}', 'semec.b@test.local', 'SEMEC B', 'GESTOR_SEMEC', NULL, '${ids.redeB}')
  ON CONFLICT (id) DO UPDATE SET cargo = excluded.cargo, escola_id = excluded.escola_id, rede_id = excluded.rede_id;
`);

// 1. Secretário de outra rede (SEMEC B) NÃO pode liberar aluno da rede A
await asUser(ids.semecB, 'semec.b@test.local', 'GESTOR_SEMEC');
await assert.rejects(
  db.query(`SELECT * FROM public.liberar_transferencia_aluno('${ids.aluno}', 'Invasão')`),
  /própria rede|42501/
);

// 2. Secretário da Francisca Mendes libera o aluno e gera protocolo
await asUser(ids.secOrigem, 'sec.origem@test.local', 'SECRETARIO');
const libRes = await db.query(`SELECT * FROM public.liberar_transferencia_aluno('${ids.aluno}', 'Mudança de bairro')`);
assert.equal(libRes.rows.length, 1);
const protocolo = libRes.rows[0].protocolo;
assert.match(protocolo, /^TRF-/);

// 3. Testar cancelamento: restaura aluno e depois libera novamente
const pendentes = await db.query(`SELECT * FROM public.listar_transferencias_aluno('${ids.escolaOrigem}', 'AGUARDANDO_RECEBIMENTO')`);
assert.equal(pendentes.rows.length, 1);
await db.query(`SELECT public.cancelar_transferencia_aluno('${pendentes.rows[0].id}')`);
await db.exec('RESET ROLE');
const alunoRestaurado = (await db.query(`SELECT escola_id, turma_id, status FROM public.alunos WHERE id = '${ids.aluno}'`)).rows[0];
assert.equal(alunoRestaurado.escola_id, ids.escolaOrigem);
assert.equal(alunoRestaurado.status, 'Ativo');

// 4. Liberar novamente e receber no Centro Esperança de Lábrea
await asUser(ids.secOrigem, 'sec.origem@test.local', 'SECRETARIO');
const protocolo2 = (await db.query(`SELECT * FROM public.liberar_transferencia_aluno('${ids.aluno}', 'Mudança definitiva')`)).rows[0].protocolo;

// SEMEC B não pode receber na escola da rede B
await asUser(ids.semecB, 'semec.b@test.local', 'GESTOR_SEMEC');
await assert.rejects(
  db.query(`SELECT public.receber_transferencia_aluno('${protocolo2}', '2026/0000001', '2019-05-10', '${ids.turmaRedeB}')`),
  /própria rede|42501/
);

// Secretário do Centro Esperança recebe o aluno na turma de destino
await asUser(ids.secDestino, 'sec.destino@test.local', 'SECRETARIO');
await db.query(`SELECT public.receber_transferencia_aluno('${protocolo2}', '2026/0000001', '2019-05-10', '${ids.turmaDestino}')`);

// Lança nova avaliação/nota/frequência no Centro Esperança (data >= transferência)
await db.exec('RESET ROLE');
await db.exec(`
  INSERT INTO public.avaliacoes(id, turma_id, disciplina, bimestre, tipo, valor_maximo, data) VALUES
    (${ids.avDestino}, '${ids.turmaDestino}', 'Matemática', '2º', 'PROVA', 10, CURRENT_DATE);
  INSERT INTO public.notas(avaliacao_id, aluno_id, valor) VALUES
    (${ids.avDestino}, '${ids.aluno}', 9.0);
  INSERT INTO public.frequencias(turma_id, aluno_id, data, tempo, disciplina, status, participacao) VALUES
    ('${ids.turmaDestino}', '${ids.aluno}', CURRENT_DATE, '1º Tempo', 'Matemática', 'P', 'Presencial');
`);

// 5. Secretário do Centro Esperança consulta o histórico consolidado e recebe AMBAS escolas!
await asUser(ids.secDestino, 'sec.destino@test.local', 'SECRETARIO');
const cons = (await db.query(
  `SELECT public.obter_historico_consolidado_turma($1::uuid, ARRAY[$2::uuid]) AS data`,
  [ids.turmaDestino, ids.aluno]
)).rows[0].data;

assert.equal(cons.notas.length, 2, 'Deve consolidar nota da origem + destino');
assert.equal(cons.frequencias.length, 2, 'Deve consolidar frequência da origem + destino');
assert.equal(cons.transferencias.length, 1, 'Deve listar a transferência recebida');
assert.equal(cons.transferencias[0].escola_origem_nome, 'Francisca Mendes');
assert.equal(cons.transferencias[0].escola_destino_nome, 'Centro Esperança de Lábrea');

// 6. SEMEC B NÃO pode consultar o histórico consolidado da turma da rede A
await asUser(ids.semecB, 'semec.b@test.local', 'GESTOR_SEMEC');
await assert.rejects(
  db.query(`SELECT public.obter_historico_consolidado_turma($1::uuid, ARRAY[$2::uuid])`, [ids.turmaDestino, ids.aluno]),
  /Sem permissão|42501/
);

console.log('Transferencias multi-tenant & consolidacao PASSED.');
await db.close();
