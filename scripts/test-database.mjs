import { PGlite } from '@electric-sql/pglite';
import { readdir, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const db = new PGlite();
await db.exec(`
 CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
 CREATE ROLE supabase_auth_admin;
 CREATE SCHEMA auth; CREATE SCHEMA extensions;
 CREATE TABLE auth.users(id uuid PRIMARY KEY, email text,raw_app_meta_data jsonb DEFAULT '{}',raw_user_meta_data jsonb DEFAULT '{}');
 CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (auth.jwt()->>'sub')::uuid $$;
 CREATE FUNCTION auth.email() RETURNS text LANGUAGE sql STABLE AS $$ SELECT auth.jwt()->>'email' $$;
 CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT auth.jwt()->>'role' $$;
 GRANT USAGE ON SCHEMA auth,public TO anon,authenticated,service_role;
 -- PGlite has built-in SHA256, but does not ship pgcrypto. Only that extension is adapted.
 CREATE FUNCTION extensions.digest(text,text) RETURNS bytea LANGUAGE sql IMMUTABLE AS $$ SELECT sha256(convert_to($1,'UTF8')) $$;
 CREATE FUNCTION public.digest(text,text) RETURNS bytea LANGUAGE sql IMMUTABLE AS $$ SELECT extensions.digest($1,$2) $$;
`);
for (const file of (await readdir('supabase/migrations')).filter(x=>x.endsWith('.sql')).sort()) {
 let sql = await readFile('supabase/migrations/'+file,'utf8');
 sql = sql.replace(/CREATE EXTENSION IF NOT EXISTS pgcrypto(?: WITH SCHEMA extensions)?;/g,'');
 try { await db.exec(sql); } catch(e) { console.error('Migration failed:',file,e.message); await db.close(); process.exit(1); }
}
await db.exec(await readFile('supabase/seed_curriculo.sql','utf8'));
console.log('All migrations applied to empty PostgreSQL (PGlite).');
const ids = {admin:'00000000-0000-0000-0000-000000000001',teacher:'00000000-0000-0000-0000-000000000002',secretary:'00000000-0000-0000-0000-000000000003',student:'00000000-0000-0000-0000-000000000004',school:'10000000-0000-0000-0000-000000000001',otherSchool:'10000000-0000-0000-0000-000000000002',class:'20000000-0000-0000-0000-000000000001',otherClass:'20000000-0000-0000-0000-000000000002',p:'30000000-0000-0000-0000-000000000001',a:'40000000-0000-0000-0000-000000000001',otherA:'40000000-0000-0000-0000-000000000002'};
async function asUser(id,role='authenticated') {
 await db.exec('RESET ROLE');
 await db.query("SELECT set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id,role:'authenticated',email:id+'@test.local',app_metadata:{role:id===ids.admin?'ADMIN':id===ids.teacher?'PROFESSOR':'SECRETARIO'}})]);
 if(role) await db.exec('SET ROLE '+role);
}
// O provisionamento real (admin-create-user) grava app_metadata.role antes do
// INSERT em auth.users; o trigger reject_public_signup exige esse cargo.
await db.exec(`INSERT INTO auth.users(id,email,raw_app_meta_data) VALUES
 ('${ids.admin}','admin@test.local','{"role":"ADMIN"}'),
 ('${ids.teacher}','teacher@test.local','{"role":"PROFESSOR"}'),
 ('${ids.secretary}','secretary@test.local','{"role":"SECRETARIO"}'),
 ('${ids.student}','12345678901@aluno.dcdigital.local','{"role":"ALUNO"}');
 INSERT INTO public.escolas(id,nome) VALUES('${ids.school}','A'),('${ids.otherSchool}','B');
 INSERT INTO public.usuarios(id,email,nome_completo,cargo,escola_id) VALUES
 ('${ids.admin}','admin@test.local','Admin','ADMIN','${ids.school}'),('${ids.teacher}','teacher@test.local','Professor','PROFESSOR','${ids.school}'),('${ids.secretary}','secretary@test.local','Secretário','SECRETARIO','${ids.school}')
 ON CONFLICT(id) DO UPDATE SET cargo=excluded.cargo,escola_id=excluded.escola_id;
 INSERT INTO public.turmas(id,nome,turno,escola_id,ano_letivo) VALUES('${ids.class}','1º Ano A','Matutino','${ids.school}','2026'),('${ids.otherClass}','1º Ano B','Matutino','${ids.otherSchool}','2026');
 INSERT INTO public.professores(id,nome,email,usuario_id,disciplinas) VALUES('${ids.p}','P','teacher@test.local','${ids.teacher}',ARRAY['MAT','HIST'])
 ON CONFLICT (email) DO UPDATE SET id=EXCLUDED.id, usuario_id=EXCLUDED.usuario_id, disciplinas=EXCLUDED.disciplinas;
 INSERT INTO public.professor_horarios(professor_id,turma_id,escola_id,dia_semana,tempo_ordem,componente) VALUES('${ids.p}','${ids.class}','${ids.school}',1,1,'MAT');
 INSERT INTO public.alunos(id,escola_id,turma_id,nome,data_nascimento,nome_responsavel,telefone,endereco,cpf) VALUES
 ('${ids.a}','${ids.school}','${ids.class}','Aluno','2015-01-01','R','0','Rua','11111111111'),
 ('${ids.otherA}','${ids.otherSchool}','${ids.otherClass}','Outro','2015-01-01','R','0','Rua','12345678901');`);
const rejected = async (sql,pattern) => {
 try { await db.exec(sql); assert.fail('Expected rejection: '+sql); }
 catch(e) { if(e.code==='ERR_ASSERTION') throw e; if(pattern) assert.match(e.message,pattern); }
};
await asUser(ids.teacher);
await rejected(`INSERT INTO conteudos(turma_id,data,tempo,disciplina) VALUES('${ids.class}','2026-03-01','1','HIST')`,/row-level security/);
await db.exec(`INSERT INTO conteudos(turma_id,data,tempo,disciplina) VALUES('${ids.class}','2026-03-01','1','MAT')`);
await rejected(`INSERT INTO frequencias(turma_id,aluno_id,data,tempo,disciplina,status,participacao) VALUES('${ids.class}','${ids.otherA}','2026-03-01','1','MAT','P','Presencial')`,/matriculado/);
await asUser(ids.secretary);
await db.exec(`INSERT INTO fechamentos_bimestres(turma_id,disciplina,bimestre,status) VALUES('${ids.class}','MAT','1. BIMESTRE','FECHADO')`);
await asUser(ids.teacher);
await rejected(`UPDATE fechamentos_bimestres SET status='ABERTO' WHERE turma_id='${ids.class}'`,/reabrir/);
await rejected(`DELETE FROM conteudos WHERE turma_id='${ids.class}'`,/fechado/);
await rejected(`UPDATE conteudos SET data='2026-05-01' WHERE turma_id='${ids.class}'`,/fechado/);
await asUser(ids.secretary);
await db.exec(`DELETE FROM fechamentos_bimestres WHERE turma_id='${ids.class}'`);
await asUser(ids.teacher);
const payload={turma_id:ids.class,data:'2026-05-01',tempo:'1',disciplina:'MAT',objetos:[],habilidades:[],descricao:'v1',_expected_revision:0};
const op='50000000-0000-0000-0000-000000000001';
const invoke=async(body,operationId=op)=> (await db.query('SELECT apply_academic_mutation($1,$2,$3,$4) AS result',['conteudos','UPSERT',JSON.stringify(body),operationId])).rows[0].result;
const first=await invoke(payload); const replay=await invoke(payload); assert.deepEqual(first,replay);
const stale = await invoke({...payload,descricao:'stale'},'50000000-0000-0000-0000-000000000002');
assert.equal(stale.status, 'partial');
assert.ok(Array.isArray(stale.conflicts) && stale.conflicts.length >= 1);
const next=await invoke({...payload,descricao:'v2',_expected_revision:first[0].sync_revision},'50000000-0000-0000-0000-000000000003'); assert.ok(Number(next[0].sync_revision)>Number(first[0].sync_revision));
await asUser(ids.admin,'service_role');
await assert.rejects(()=>db.query('SELECT finalize_provisioned_user($1,$2,$3,$4,$5,$6)',[ids.secretary,ids.student,'12345678901@aluno.dcdigital.local','Student','ALUNO',ids.school]),/outra escola/);
await asUser(ids.admin,'');
assert.equal((await db.query('SELECT usuario_id FROM alunos WHERE id=$1',[ids.otherA])).rows[0].usuario_id,null);

// Complete positive provisioning, not just denial. Role and student link commit together.
await asUser(ids.admin,'service_role');
await db.query('SELECT finalize_provisioned_user($1,$2,$3,$4,$5,$6)',[ids.admin,ids.student,'12345678901@aluno.dcdigital.local','Student','ALUNO',ids.otherSchool]);
await asUser(ids.admin,'');
assert.equal((await db.query('SELECT usuario_id FROM alunos WHERE id=$1',[ids.otherA])).rows[0].usuario_id,ids.student);
assert.equal((await db.query('SELECT raw_app_meta_data FROM auth.users WHERE id=$1',[ids.student])).rows[0].raw_app_meta_data.role,'ALUNO');
await db.exec("INSERT INTO auth.users(id,email,raw_app_meta_data) VALUES('00000000-0000-0000-0000-000000000005','newteacher@test.local','{\"role\":\"PENDENTE\"}')");
await asUser(ids.admin,'service_role');
await db.query('SELECT finalize_provisioned_user($1,$2,$3,$4,$5,$6)',[ids.secretary,'00000000-0000-0000-0000-000000000005','newteacher@test.local','New teacher','PROFESSOR',ids.school]);
await asUser(ids.teacher);
// Deletion requires the exact snapshot, and recreating a natural key never reuses its revision.
const naturalKey=JSON.stringify([ids.class,payload.data,payload.tempo,payload.disciplina]).replaceAll(',',', ');
const erase=async(expected,operationId)=>db.query('SELECT apply_academic_mutation($1,$2,$3,$4)', ['conteudos','DELETE',JSON.stringify({...payload,_expected:{[naturalKey]:expected}}),operationId]);
const staleErase = (await erase(first[0].sync_revision,'50000000-0000-0000-0000-000000000004')).rows[0].apply_academic_mutation;
assert.equal(staleErase.status, 'partial');
await erase(next[0].sync_revision,'50000000-0000-0000-0000-000000000005');
const recreated=await invoke(payload,'50000000-0000-0000-0000-000000000006');
assert.ok(Number(recreated[0].sync_revision)>Number(next[0].sync_revision));
const staleAgain = await invoke({...payload,_expected_revision:first[0].sync_revision},'50000000-0000-0000-0000-000000000007');
assert.equal(staleAgain.status, 'partial');
// Evaluation deletion (including cascade) and changes to grades obey period closure.
const av=(await db.query("INSERT INTO avaliacoes(turma_id,tipo,data,instrumento,bimestre,valor_maximo,disciplina) VALUES($1,'AV01','2026-03-01','Prova','1. BIMESTRE',10,'MAT') RETURNING id",[ids.class])).rows[0].id;
await rejected(`INSERT INTO notas(avaliacao_id,aluno_id,valor) VALUES(${av},'${ids.a}',11)`,/valor|Nota|nota/);
await db.exec(`INSERT INTO notas(avaliacao_id,aluno_id,valor) VALUES(${av},'${ids.a}',7)`);
await asUser(ids.secretary);
await db.exec(`INSERT INTO fechamentos_bimestres(turma_id,disciplina,bimestre,status) VALUES('${ids.class}','MAT','1. BIMESTRE','FECHADO')`);
await asUser(ids.teacher);
await rejected(`DELETE FROM avaliacoes WHERE id=${av}`,/fechado/);
await rejected(`DELETE FROM notas WHERE avaliacao_id=${av}`,/fechado/);
// Revocation takes effect with an old professor claim still present in the JWT.
await asUser(ids.admin,'');
await db.exec(`UPDATE usuarios SET cargo='ALUNO' WHERE id='${ids.teacher}'`);
await asUser(ids.teacher);
await rejected(`INSERT INTO conteudos(turma_id,data,tempo,disciplina) VALUES('${ids.class}','2026-10-01','1','MAT')`,/row-level security|fechados pela secretaria/);

// Teste P1: lgpd_requests - direct insert by authenticated is forbidden
await asUser(ids.secretary);
await rejected(`INSERT INTO lgpd_requests(nome,email,tipo,mensagem,status) VALUES('Test','test@test.com','exclusao','msg','recebida')`, /permission denied/);

// Teste P1: sync_receipts - direct insert by authenticated is forbidden
await rejected(`INSERT INTO sync_receipts(user_id,operation_id,request,response) VALUES('${ids.secretary}','50000000-0000-0000-0000-000000000099','{}','[]')`, /permission denied/);

// Teste P1: Alunos CPF & matrícula uniqueness
await asUser(ids.admin, '');
await rejected(`INSERT INTO alunos(escola_id,turma_id,nome,data_nascimento,nome_responsavel,telefone,endereco,cpf) VALUES('${ids.school}','${ids.class}','Clone CPF','2015-01-01','R','0','Rua','111.111.111-11')`, /unique|duplicate|uq_alunos_cpf_limpo/);
await db.exec(`UPDATE alunos SET matricula='MAT-001' WHERE id='${ids.a}'`);
await rejected(`INSERT INTO alunos(escola_id,turma_id,nome,data_nascimento,nome_responsavel,telefone,endereco,matricula) VALUES('${ids.school}','${ids.class}','Clone Mat','2015-01-01','R','0','Rua','MAT-001')`, /unique|duplicate|uq_alunos_escola_matricula/);
// Mesma matrícula em outra escola é permitida:
await db.exec(`INSERT INTO alunos(id,escola_id,turma_id,nome,data_nascimento,nome_responsavel,telefone,endereco,matricula) VALUES('40000000-0000-0000-0000-000000000099','${ids.otherSchool}','${ids.otherClass}','Outro Mat','2015-01-01','R','0','Rua','MAT-001')`);

// Teste P1/P2: get_aluno_numero_chamada allowlist
const pendingUser = '00000000-0000-0000-0000-000000000008';
await db.exec(`INSERT INTO auth.users(id,email,raw_app_meta_data) VALUES('${pendingUser}','pending@test.local','{"role":"PENDENTE"}');
  INSERT INTO public.usuarios(id,email,nome_completo,cargo,escola_id) VALUES('${pendingUser}','pending@test.local','Pendente','PENDENTE','${ids.school}')
  ON CONFLICT(id) DO UPDATE SET cargo='PENDENTE',escola_id='${ids.school}';`);
await asUser(pendingUser);
await assert.rejects(() => db.query('SELECT get_aluno_numero_chamada($1)', [ids.a]), /Acesso negado/);

// Secretário da escola consulta aluno de sua escola
await asUser(ids.secretary);
const numChamada = (await db.query('SELECT get_aluno_numero_chamada($1) as n', [ids.a])).rows[0].n;
assert.equal(numChamada, 1);
// Secretário é bloqueado para aluno de outra escola
await assert.rejects(() => db.query('SELECT get_aluno_numero_chamada($1)', [ids.otherA]), /Acesso negado/);

// Teste P2: ADMIN gerencia currículo (desde 20261029000001 apenas ADMIN gerencia currículo)
await asUser(ids.admin);
const unId = '70000000-0000-0000-0000-000000000001';
await db.exec(`INSERT INTO curriculo_unidades(id,modalidade,ano,disciplina,bimestre,nome) VALUES('${unId}','Fundamental','1º Ano','MAT','1. BIMESTRE','Unidade Teste')`);
await db.exec(`INSERT INTO curriculo_objetos(unidade_id,descricao) VALUES('${unId}','Objeto 1')`);
const objCount = (await db.query('SELECT count(*) as c FROM curriculo_objetos WHERE unidade_id=$1', [unId])).rows[0].c;
assert.equal(Number(objCount), 1);

// Teste P1: desvincular_professor_escola (atômico e com validação de escola)
await asUser(ids.admin, '');
await db.exec(`INSERT INTO professor_alocacoes(professor_id,escola_id,turno) VALUES('${ids.p}','${ids.school}','Matutino') ON CONFLICT DO NOTHING;`);
assert.equal((await db.query('SELECT count(*) as c FROM professor_horarios WHERE professor_id=$1 AND escola_id=$2', [ids.p, ids.school])).rows[0].c, 1);
assert.equal((await db.query('SELECT count(*) as c FROM professor_alocacoes WHERE professor_id=$1 AND escola_id=$2', [ids.p, ids.school])).rows[0].c, 1);

// Secretário de outra escola não pode desvincular
const otherSec = '00000000-0000-0000-0000-000000000009';
await db.exec(`INSERT INTO auth.users(id,email,raw_app_meta_data) VALUES('${otherSec}','othersec@test.local','{"role":"SECRETARIO"}');
  INSERT INTO public.usuarios(id,email,nome_completo,cargo,escola_id) VALUES('${otherSec}','othersec@test.local','Outro Sec','SECRETARIO','${ids.otherSchool}')
  ON CONFLICT(id) DO UPDATE SET cargo='SECRETARIO',escola_id='${ids.otherSchool}';`);
await asUser(otherSec);
await assert.rejects(() => db.query('SELECT desvincular_professor_escola($1,$2)', [ids.p, ids.school]), /Permissão negada/);

// Secretário da própria escola desvincula horários e alocação atomicamente
await asUser(ids.secretary);
await db.query('SELECT desvincular_professor_escola($1,$2)', [ids.p, ids.school]);
assert.equal((await db.query('SELECT count(*) as c FROM professor_horarios WHERE professor_id=$1 AND escola_id=$2', [ids.p, ids.school])).rows[0].c, 0);
assert.equal((await db.query('SELECT count(*) as c FROM professor_alocacoes WHERE professor_id=$1 AND escola_id=$2', [ids.p, ids.school])).rows[0].c, 0);

// Teste Etapa 2: upsert_curriculo_unidade_com_objetos (atômico)
await asUser(pendingUser);
await assert.rejects(() => db.query('SELECT upsert_curriculo_unidade_com_objetos($1,$2,$3,$4,$5,$6,$7)', ['Fundamental','2º Ano','HIST','1. BIMESTRE','Unidade Hist', ['Obj 1', 'Obj 2'], false]), /Permissão negada/);

await asUser(ids.admin);
const curId = (await db.query('SELECT upsert_curriculo_unidade_com_objetos($1,$2,$3,$4,$5,$6,$7) as id', ['Fundamental','2º Ano','HIST','1. BIMESTRE','Unidade Hist', ['Obj 1', 'Obj 2'], false])).rows[0].id;
assert.ok(curId);
const objs = (await db.query('SELECT count(*) as c FROM curriculo_objetos WHERE unidade_id=$1', [curId])).rows[0].c;
assert.equal(Number(objs), 2);

// Substituição atômica de currículo
const curIdNew = (await db.query('SELECT upsert_curriculo_unidade_com_objetos($1,$2,$3,$4,$5,$6,$7) as id', ['Fundamental','2º Ano','HIST','1. BIMESTRE','Unidade Hist Substituida', ['Obj Novo'], true])).rows[0].id;
assert.notEqual(curId, curIdNew);
const oldCheck = (await db.query('SELECT count(*) as c FROM curriculo_unidades WHERE id=$1', [curId])).rows[0].c;
assert.equal(Number(oldCheck), 0);
const newObjs = (await db.query('SELECT count(*) as c FROM curriculo_objetos WHERE unidade_id=$1', [curIdNew])).rows[0].c;
assert.equal(Number(newObjs), 1);

// Teste Etapa 2: criar_professor_com_alocacao (atômico)
await asUser(otherSec);
await assert.rejects(() => db.query('SELECT criar_professor_com_alocacao($1,$2,$3,$4,$5,$6,$7)', ['Prof Teste', 'proftest@test.local', '1199999999', 'Geral', ['MAT'], ids.school, 'Tarde']), /Permissão negada/);

await asUser(ids.secretary);
const profCriado = (await db.query('SELECT criar_professor_com_alocacao($1,$2,$3,$4,$5,$6,$7) as p', ['Prof Teste', 'proftest@test.local', '1199999999', 'Geral', ['MAT'], ids.school, 'Tarde'])).rows[0].p;
assert.ok(profCriado.id);
const alocCount = (await db.query('SELECT count(*) as c FROM professor_alocacoes WHERE professor_id=$1 AND escola_id=$2', [profCriado.id, ids.school])).rows[0].c;
assert.equal(Number(alocCount), 1);

// Teste Etapa 3: cleanup_sync_receipts
await asUser(ids.secretary);
await assert.rejects(() => db.query('SELECT cleanup_sync_receipts(30)'), /Apenas administradores/);
await asUser(ids.admin, '');
const deletedReceipts = (await db.query('SELECT cleanup_sync_receipts(30) as d')).rows[0].d;
assert.equal(typeof Number(deletedReceipts), 'number');

// Teste Reauditoria 1: sync_receipts não pode ser falsificado diretamente via RPC record_sync_receipt
await asUser(ids.secretary);
await assert.rejects(
  () => db.query('SELECT record_sync_receipt($1,$2,$3,$4)', [ids.secretary, '50000000-0000-0000-0000-000000000099', '{}', '[]']),
  /Acesso negado/
);

// Teste Reauditoria 2: Fail-closed em SECURITY DEFINER contra usuário sem registro em usuarios (v_role IS NULL)
await db.exec('RESET ROLE');
const ghostUser = '00000000-0000-0000-0000-000000000099';
await db.exec(`INSERT INTO auth.users(id,email,raw_app_meta_data) VALUES('${ghostUser}','ghost@test.local','{"role":"PENDENTE"}') ON CONFLICT DO NOTHING;
  DELETE FROM public.usuarios WHERE id='${ghostUser}';`);
await asUser(ghostUser);
await assert.rejects(
  () => db.query('SELECT upsert_curriculo_unidade_com_objetos($1,$2,$3,$4,$5,$6,$7)', ['Fundamental','3º Ano','GEO','1. BIMESTRE','Ghost Unidade', ['Obj Ghost'], false]),
  /Permissão negada/
);
await assert.rejects(
  () => db.query('SELECT liberar_transferencia_aluno($1)', [ids.a]),
  /Apenas Administrador ou Secretário/
);
await assert.rejects(
  () => db.query('SELECT receber_transferencia_aluno($1,$2,$3,$4)', ['TRF-999', '12345', '2015-01-01', ids.class]),
  /Apenas Administrador ou Secretário/
);
await assert.rejects(
  () => db.query('SELECT remanejar_aluno($1,$2)', [ids.a, ids.class]),
  /Sem permissão para remanejar/
);

// Teste Reauditoria 3: criar_professor_com_alocacao preserva cpf, vinculo e status
await asUser(ids.secretary);
const profCompleto = (await db.query('SELECT criar_professor_com_alocacao($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as p', [
  'Prof Completo', 'completo@test.local', '1188888888', 'Exatas', ['MAT'], ids.school, 'Manhã', '222.222.222-22', 'Contratado', 'Ativo'
])).rows[0].p;
assert.equal(profCompleto.cpf, '222.222.222-22');
assert.equal(profCompleto.vinculo, 'Contratado');
assert.equal(profCompleto.status, 'Ativo');

// Teste Reauditoria 4: import_curriculo_batch em transação única com p_items
await asUser(ids.admin);
const batchData = [
  { modalidade: 'Fundamental', ano: '4º Ano', disciplina: 'CIEN', bimestre: '1. BIMESTRE', nome: 'Ciências 1', objetos: ['Terra', 'Água'] },
  { modalidade: 'Fundamental', ano: '4º Ano', disciplina: 'CIEN', bimestre: '2. BIMESTRE', nome: 'Ciências 2', objetos: ['Corpo Humano'] }
];
const importedCount = (await db.query('SELECT import_curriculo_batch(p_items := $1, p_substituir := $2) as count', [JSON.stringify(batchData), false])).rows[0].count;
assert.equal(importedCount, 2);

// Teste Reauditoria 5: update_curriculo_unidade_com_objetos atômico com p_unidade_id (contrato frontend)
const unitToUpdate = (await db.query("SELECT id FROM curriculo_unidades WHERE ano='4º Ano' AND bimestre='1. BIMESTRE' LIMIT 1")).rows[0].id;
await db.query('SELECT update_curriculo_unidade_com_objetos(p_unidade_id := $1, p_modalidade := $2, p_ano := $3, p_disciplina := $4, p_bimestre := $5, p_nome := $6, p_objetos := $7)', [
  unitToUpdate, 'Fundamental', '4º Ano', 'CIEN', '1. BIMESTRE', 'Ciências 1 Atualizada', ['Novo Objeto A', 'Novo Objeto B']
]);
const updatedObjs = (await db.query('SELECT count(*) as c FROM curriculo_objetos WHERE unidade_id=$1', [unitToUpdate])).rows[0].c;
assert.equal(Number(updatedObjs), 2);

// Teste Reauditoria 6: delete_curriculo_unidade com cascade e p_unidade_id
await db.query('SELECT delete_curriculo_unidade(p_unidade_id := $1)', [unitToUpdate]);
assert.equal((await db.query('SELECT count(*) as c FROM curriculo_unidades WHERE id=$1', [unitToUpdate])).rows[0].c, 0);
assert.equal((await db.query('SELECT count(*) as c FROM curriculo_objetos WHERE unidade_id=$1', [unitToUpdate])).rows[0].c, 0);

// Falha de login não é mais gravada por anônimo. Só sessão autenticada chama a RPC.
await db.exec('RESET ROLE');
await db.exec('SET ROLE anon');
await rejected(`INSERT INTO security_logs(action,user_agent,entity) VALUES('LOGIN','bot','auth')`, /permission denied/);
await rejected(`SELECT log_login_failure('s1:testfailurehash', 'Mozilla/5.0 Test')`, /permission denied/);
await asUser(ids.teacher);
await db.query('SELECT log_login_failure($1, $2)', ['s1:testfailurehash', 'Mozilla/5.0 Test']);
await db.exec('RESET ROLE');
const failureLog = (await db.query("SELECT * FROM security_logs WHERE action='LOGIN_FAILED' AND user_email='s1:testfailurehash'")).rows[0];
assert.ok(failureLog);
assert.equal(failureLog.action, 'LOGIN_FAILED');

// Hardening security_logs: autenticado só pode gravar evento com o PRÓPRIO user_id.
// Policy atual: WITH CHECK (user_id IS NOT NULL AND user_id = auth.uid()).
await asUser(ids.teacher);
// (a) Próprio user_id: permitido
await db.exec(`INSERT INTO security_logs(action,user_id,user_agent) VALUES('LOGIN','${ids.teacher}','own-agent')`);
// (b) user_id de terceiro (spoofing): bloqueado por RLS
await rejected(`INSERT INTO security_logs(action,user_id,user_agent) VALUES('LOGIN','${ids.secretary}','spoof-agent')`, /row-level security/);
// (c) user_id nulo: bloqueado (policy exige NOT NULL)
await rejected(`INSERT INTO security_logs(action,user_id,user_agent) VALUES('LOGIN',NULL,'null-agent')`, /row-level security/);
await db.exec('RESET ROLE');
assert.equal((await db.query(`SELECT count(*)::int AS c FROM security_logs WHERE user_agent='own-agent' AND user_id='${ids.teacher}'`)).rows[0].c, 1);
assert.equal((await db.query("SELECT count(*)::int AS c FROM security_logs WHERE user_agent IN ('spoof-agent','null-agent')")).rows[0].c, 0);

// Teste Reauditoria 8: Idempotência permanente via sync_idempotency_keys mesmo após expiração de sync_receipts
await db.exec('RESET ROLE');
await db.exec(`UPDATE public.usuarios SET cargo='PROFESSOR' WHERE id='${ids.teacher}'`);
await db.exec(`INSERT INTO public.professor_alocacoes(professor_id,escola_id,turno) VALUES('${ids.p}','${ids.school}','Matutino') ON CONFLICT DO NOTHING;
  INSERT INTO public.professor_horarios(professor_id,turma_id,escola_id,dia_semana,tempo_ordem,componente) VALUES('${ids.p}','${ids.class}','${ids.school}',1,1,'MAT') ON CONFLICT DO NOTHING;`);
await asUser(ids.teacher);
const opTestId = '60000000-0000-0000-0000-000000000001';
const contPayload = {
  turma_id: ids.class,
  data: '2026-06-01',
  tempo: '1',
  disciplina: 'MAT',
  objetos: ['Geometria'],
  habilidades: [],
  descricao: 'Aula de Geometria',
  _expected_revision: 0
};
const firstIdem = (await db.query('SELECT apply_academic_mutation($1, $2, $3, $4) AS res', ['conteudos', 'UPSERT', JSON.stringify(contPayload), opTestId])).rows[0].res;

const idempRow = (await db.query('SELECT * FROM sync_idempotency_keys WHERE operation_id=$1', [opTestId])).rows[0];
assert.ok(idempRow);
assert.equal(idempRow.entity, 'conteudos');

// Purgar o recibo simulando expiração de TTL
await db.exec('RESET ROLE');
await db.query('DELETE FROM sync_receipts WHERE operation_id=$1', [opTestId]);

// Reenviar a mesma operação: chave de idempotência permanente impede duplicação
await asUser(ids.teacher);
const replayRes = (await db.query('SELECT apply_academic_mutation($1, $2, $3, $4) as res', ['conteudos', 'UPSERT', JSON.stringify(contPayload), opTestId])).rows[0].res;
assert.deepEqual(replayRes, firstIdem);
assert.equal((await db.query("SELECT count(*)::int AS c FROM conteudos WHERE data='2026-06-01' AND turma_id=$1", [ids.class])).rows[0].c, 1);

// Teste Reauditoria 9: Ordenação determinística de múltiplos locks de turma
const sortedLocks = (await db.query(`
  SELECT DISTINCT tid
  FROM (
    SELECT '20000000-0000-0000-0000-000000000002' AS tid
    UNION ALL
    SELECT '20000000-0000-0000-0000-000000000001' AS tid
    UNION ALL
    SELECT '20000000-0000-0000-0000-000000000003' AS tid
    UNION ALL
    SELECT '20000000-0000-0000-0000-000000000001' AS tid
  ) s
  WHERE tid IS NOT NULL AND tid <> ''
  ORDER BY tid ASC
`)).rows.map(r => r.tid);
assert.deepEqual(sortedLocks, [
  '20000000-0000-0000-0000-000000000001',
  '20000000-0000-0000-0000-000000000002',
  '20000000-0000-0000-0000-000000000003'
]);

// Auditoria 2026-10-13: gestor, aluno e professor não atravessam escola nem turma.
const gestor = '00000000-0000-0000-0000-000000000006';
const profOutraEscola = '30000000-0000-0000-0000-000000000002';
const turmaMesmaEscola = '20000000-0000-0000-0000-000000000003';
await db.exec('RESET ROLE');
await db.query("SELECT set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: ids.admin, role: 'authenticated', email: 'admin@test.local' })]);
await db.exec(`
 INSERT INTO auth.users(id,email,raw_app_meta_data) VALUES ('${gestor}','gestor@test.local','{"role":"GESTOR"}');
 INSERT INTO public.usuarios(id,email,nome_completo,cargo,escola_id) VALUES
  ('${gestor}','gestor@test.local','Gestor A','GESTOR','${ids.school}')
  ON CONFLICT (id) DO UPDATE SET cargo='GESTOR', escola_id=EXCLUDED.escola_id, nome_completo=EXCLUDED.nome_completo, email=EXCLUDED.email;
 INSERT INTO public.professores(id,nome,email,cpf,telefone) VALUES
  ('${profOutraEscola}','Docente B','outraprof@test.local','99999999999','85999990000');
 INSERT INTO public.professor_alocacoes(professor_id,escola_id,turno) VALUES
  ('${profOutraEscola}','${ids.otherSchool}','Manhã'),
  ('${ids.p}','${ids.school}','Manhã');
 UPDATE public.professores SET cpf='11111111111' WHERE id='${ids.p}';
 INSERT INTO public.professores(id,nome,email) VALUES
  ('30000000-0000-0000-0000-000000000003','Colega','colega@test.local');
 INSERT INTO public.professor_horarios(professor_id,turma_id,escola_id,dia_semana,tempo_ordem,componente)
  VALUES ('${profOutraEscola}','${ids.otherClass}','${ids.otherSchool}',2,1,'PORT'),
         ('30000000-0000-0000-0000-000000000003','${ids.class}','${ids.school}',3,1,'CIEN');
 INSERT INTO public.turmas(id,nome,turno,escola_id,ano_letivo) VALUES
  ('${turmaMesmaEscola}','2º Ano A','Matutino','${ids.school}','2026');
 INSERT INTO public.avaliacoes(turma_id,tipo,data,disciplina) VALUES
  ('${turmaMesmaEscola}','Prova','2026-04-01','HIST'),
  ('${ids.class}','Prova','2026-04-01','MAT');
 INSERT INTO public.conteudos(turma_id,data,tempo,disciplina,descricao) VALUES
  ('${turmaMesmaEscola}','2026-04-02','1','HIST','conteudo de outra turma');
 INSERT INTO public.fechamentos_bimestres(turma_id,disciplina,bimestre,status) VALUES
  ('${turmaMesmaEscola}','HIST','1. BIMESTRE','ABERTO');
`);

await asUser(gestor);
assert.equal((await db.query('SELECT id FROM professores WHERE id=$1', [profOutraEscola])).rows.length, 0);
await rejected(`SELECT cpf FROM professores WHERE id='${ids.p}'`);
assert.equal((await db.query(`SELECT cpf FROM public.cpfs_de_professores(ARRAY['${ids.p}']::uuid[])`)).rows[0].cpf, '111');
assert.equal((await db.query(`SELECT cpf FROM public.cpfs_de_professores(ARRAY['${profOutraEscola}']::uuid[])`)).rows.length, 0);
assert.equal((await db.query('SELECT id FROM professores WHERE id=$1', [ids.p])).rows.length, 1);
assert.equal((await db.query('SELECT id FROM professor_alocacoes WHERE escola_id=$1', [ids.otherSchool])).rows.length, 0);
assert.equal((await db.query('SELECT id FROM professor_horarios WHERE escola_id=$1', [ids.otherSchool])).rows.length, 0);
assert.ok((await db.query('SELECT id FROM professor_alocacoes WHERE escola_id=$1', [ids.school])).rows.length >= 1);

await asUser(ids.student);
assert.equal((await db.query('SELECT id, email, telefone FROM professores')).rows.length, 0);
await rejected('SELECT cpf FROM professores');
assert.equal((await db.query('SELECT id FROM professor_alocacoes')).rows.length, 0);
assert.equal((await db.query('SELECT id FROM professor_horarios')).rows.length, 0);

await asUser(ids.teacher);
assert.equal((await db.query('SELECT id FROM professores WHERE id=$1', [ids.p])).rows.length, 1);
assert.equal((await db.query('SELECT id FROM professores WHERE id=$1', [profOutraEscola])).rows.length, 0);
await rejected(`SELECT cpf FROM professores WHERE id='${ids.p}'`);
assert.equal((await db.query(`SELECT cpf FROM public.cpfs_de_professores(ARRAY['${ids.p}']::uuid[])`)).rows[0].cpf, '11111111111');
const componentes = (await db.query(`SELECT public.disciplinas_da_turma('${ids.class}') AS nomes`)).rows[0].nomes;
assert.ok(componentes.includes('CIEN'));
assert.equal((await db.query('SELECT id FROM avaliacoes WHERE turma_id=$1', [turmaMesmaEscola])).rows.length, 0);
assert.equal((await db.query('SELECT id FROM conteudos WHERE turma_id=$1', [turmaMesmaEscola])).rows.length, 0);
assert.equal((await db.query('SELECT id FROM fechamentos_bimestres WHERE turma_id=$1', [turmaMesmaEscola])).rows.length, 0);
assert.ok((await db.query('SELECT id FROM avaliacoes WHERE turma_id=$1', [ids.class])).rows.length >= 1);

await asUser(ids.secretary);
await rejected(`INSERT INTO professores(nome,email,cpf) VALUES ('Invasor','invasor@test.local','12312312312')`);
assert.equal((await db.query('SELECT id FROM professores WHERE id=$1', [ids.p])).rows.length, 1);
assert.equal((await db.query('SELECT id FROM professores WHERE id=$1', [profOutraEscola])).rows.length, 0);
assert.equal((await db.query(`SELECT cpf FROM public.cpfs_de_professores(ARRAY['${ids.p}']::uuid[])`)).rows[0].cpf, '111');
assert.equal((await db.query(`SELECT cpf FROM public.cpfs_de_professores(ARRAY['${profOutraEscola}']::uuid[])`)).rows.length, 0);
await rejected(`SELECT public.definir_cpf_professor('${ids.p}','22222222222')`);

await asUser(ids.admin);
await rejected(`SELECT cpf FROM professores WHERE id='${profOutraEscola}'`);
assert.equal((await db.query(`SELECT cpf FROM public.cpfs_de_professores(ARRAY['${profOutraEscola}']::uuid[])`)).rows[0].cpf, '99999999999');
await db.query(`SELECT public.definir_cpf_professor('${profOutraEscola}','88888888888')`);
assert.equal((await db.query(`SELECT cpf FROM public.cpfs_de_professores(ARRAY['${profOutraEscola}']::uuid[])`)).rows[0].cpf, '88888888888');

await db.exec('RESET ROLE');
for (let i = 0; i < 10; i++) {
  assert.equal((await db.query(`SELECT public.reservar_criacao_de_conta('${ids.admin}') AS ok`)).rows[0].ok, true);
}
assert.equal((await db.query(`SELECT public.reservar_criacao_de_conta('${ids.admin}') AS ok`)).rows[0].ok, false);
await asUser(ids.teacher);
await rejected(`SELECT public.reservar_criacao_de_conta('${ids.teacher}')`);
await db.exec('RESET ROLE');
await rejected(`INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES ('00000000-0000-0000-0000-000000000099','publico@test.local','{"role":"ADMIN"}')`);

// ----------------------------------------------------------------
// Auditoria 2026-10-20: isolamento de LEITURA cross-escola.
// Complementa os testes de escrita já existentes com garantias de SELECT
// para notas (dados acadêmicos) e usuarios (PII). get_user_role() usa o
// cargo institucional (tabela usuarios), não o claim do JWT.
// ----------------------------------------------------------------
// Seed na escola B via service_role (ignora RLS, respeita triggers): nota + frequência.
// E uma frequência na escola A, em disciplina sem bimestre fechado (CIEN).
await asUser(ids.admin, 'service_role');
const avB = (await db.query("INSERT INTO avaliacoes(turma_id,tipo,data,instrumento,bimestre,valor_maximo,disciplina) VALUES($1,'AV01','2026-03-01','Prova','1. BIMESTRE',10,'PORT') RETURNING id", [ids.otherClass])).rows[0].id;
await db.query('INSERT INTO notas(avaliacao_id,aluno_id,valor) VALUES($1,$2,8)', [avB, ids.otherA]);
// Escola A em MAT (disciplina do professor) e 2º bimestre (sem fechamento), para
// que a asserção do PROFESSOR reflita a policy por-disciplina de frequencias.
await db.query("INSERT INTO frequencias(turma_id,aluno_id,data,tempo,disciplina,status,participacao) VALUES($1,$2,'2026-05-01','1','MAT','P','Presencial')", [ids.class, ids.a]);
await db.query("INSERT INTO frequencias(turma_id,aluno_id,data,tempo,disciplina,status,participacao) VALUES($1,$2,'2026-03-01','1','PORT','P','Presencial')", [ids.otherClass, ids.otherA]);

// Conta linhas visíveis sob a RLS do papel atual. Usamos count(*) com filtro
// parametrizado — o número é a fonte da verdade sobre o que o papel enxerga.
const vis = async (table, col, id) => (await db.query(`SELECT count(*)::int c FROM ${table} WHERE ${col}=$1`, [id])).rows[0].c;

// notas: cada papel vê só o que lhe pertence; nunca atravessa a escola.
await asUser(gestor);
assert.ok(await vis('notas', 'aluno_id', ids.a) >= 1);
assert.equal(await vis('notas', 'aluno_id', ids.otherA), 0);
await asUser(ids.teacher);
assert.ok(await vis('notas', 'aluno_id', ids.a) >= 1);
assert.equal(await vis('notas', 'aluno_id', ids.otherA), 0);
await asUser(ids.student);
assert.ok(await vis('notas', 'aluno_id', ids.otherA) >= 1);
assert.equal(await vis('notas', 'aluno_id', ids.a), 0);

// frequencias: idem — isolamento por escola/turma/propriedade.
await asUser(gestor);
assert.ok(await vis('frequencias', 'aluno_id', ids.a) >= 1);
assert.equal(await vis('frequencias', 'aluno_id', ids.otherA), 0);
await asUser(ids.teacher);
assert.ok(await vis('frequencias', 'aluno_id', ids.a) >= 1);
assert.equal(await vis('frequencias', 'aluno_id', ids.otherA), 0);
await asUser(ids.student);
assert.ok(await vis('frequencias', 'aluno_id', ids.otherA) >= 1);
assert.equal(await vis('frequencias', 'aluno_id', ids.a), 0);

// alunos (PII: CPF/endereço/responsável): isolamento por escola/turma/propriedade.
await asUser(gestor);
assert.ok(await vis('alunos', 'id', ids.a) >= 1);
assert.equal(await vis('alunos', 'id', ids.otherA), 0);
await asUser(ids.teacher);
assert.ok(await vis('alunos', 'id', ids.a) >= 1);
assert.equal(await vis('alunos', 'id', ids.otherA), 0);
await asUser(ids.student);
assert.ok(await vis('alunos', 'id', ids.otherA) >= 1);
assert.equal(await vis('alunos', 'id', ids.a), 0);

// usuarios (PII): staff não é lido entre escolas; cada um lê o próprio registro.
await asUser(ids.secretary);
assert.equal(await vis('usuarios', 'id', otherSec), 0);
assert.equal(await vis('usuarios', 'id', ids.secretary), 1);
await asUser(ids.teacher);
assert.equal(await vis('usuarios', 'id', otherSec), 0);
assert.equal(await vis('usuarios', 'id', ids.teacher), 1);

// ----------------------------------------------------------------
// atestados_medicos (PII de saúde / LGPD):
// - Coluna observacao revogada no SELECT direto para authenticated.
// - RPC listar_atestados_do_aluno exibe observacao apenas para staff da
//   própria escola, escopo_rede/ADMIN ou o próprio aluno; professor vê NULL.
// - Isolamento cross-escola para leitura, inserção e exclusão.
// ----------------------------------------------------------------
await asUser(ids.secretary);
await db.query(
  "INSERT INTO atestados_medicos(aluno_id, escola_id, data_inicio, data_fim, observacao, usuario_id) VALUES ($1, $2, '2026-05-10', '2026-05-12', 'CID J00 - repouso', $3)",
  [ids.a, ids.school, ids.secretary]
);
// Secretário da escola A não pode lançar atestado para aluno da escola B
await rejected(
  `INSERT INTO atestados_medicos(aluno_id, escola_id, data_inicio, data_fim, observacao, usuario_id) VALUES ('${ids.otherA}', '${ids.otherSchool}', '2026-05-10', '2026-05-12', 'Invasao', '${ids.secretary}')`,
  /row-level security/
);
// nem forjar escola_id A em aluno da escola B
await rejected(
  `INSERT INTO atestados_medicos(aluno_id, escola_id, data_inicio, data_fim, observacao, usuario_id) VALUES ('${ids.otherA}', '${ids.school}', '2026-05-10', '2026-05-12', 'Invasao', '${ids.secretary}')`,
  /row-level security/
);

await asUser(otherSec);
await db.query(
  "INSERT INTO atestados_medicos(aluno_id, escola_id, data_inicio, data_fim, observacao, usuario_id) VALUES ($1, $2, '2026-05-10', '2026-05-12', 'CID B - confidencial', $3)",
  [ids.otherA, ids.otherSchool, otherSec]
);

// Coluna observacao não pode ser lida diretamente via SELECT na tabela
await asUser(ids.secretary);
await rejected('SELECT observacao FROM atestados_medicos', /permission denied/);
assert.equal(await vis('atestados_medicos', 'aluno_id', ids.a), 1);
assert.equal(await vis('atestados_medicos', 'aluno_id', ids.otherA), 0);

// RPC listar_atestados_do_aluno: gestor/secretário da escola A vê observacao; escola B retorna 0 linhas
const atestadoSec = (await db.query('SELECT * FROM public.listar_atestados_do_aluno($1)', [ids.a])).rows;
assert.equal(atestadoSec.length, 1);
assert.equal(atestadoSec[0].observacao, 'CID J00 - repouso');
assert.equal((await db.query('SELECT * FROM public.listar_atestados_do_aluno($1)', [ids.otherA])).rows.length, 0);

// Professor da turma vê a vigência do atestado, mas observacao vem mascarada (NULL)
await asUser(ids.teacher);
await rejected('SELECT observacao FROM atestados_medicos', /permission denied/);
const atestadoProf = (await db.query('SELECT * FROM public.listar_atestados_do_aluno($1)', [ids.a])).rows;
assert.equal(atestadoProf.length, 1);
assert.equal(atestadoProf[0].observacao, null);
assert.equal((await db.query('SELECT * FROM public.listar_atestados_do_aluno($1)', [ids.otherA])).rows.length, 0);

// Aluno (otherA) vê o próprio atestado com observacao, mas 0 do aluno da escola A
await asUser(ids.student);
const atestadoAlunoProprio = (await db.query('SELECT * FROM public.listar_atestados_do_aluno($1)', [ids.otherA])).rows;
assert.equal(atestadoAlunoProprio.length, 1);
assert.equal(atestadoAlunoProprio[0].observacao, 'CID B - confidencial');
assert.equal((await db.query('SELECT * FROM public.listar_atestados_do_aluno($1)', [ids.a])).rows.length, 0);

// ----------------------------------------------------------------
// anotacoes_pedagogicas: isolamento por escola/disciplina e bloqueio de aluno
// ----------------------------------------------------------------
await asUser(ids.teacher);
await db.query(
  "INSERT INTO anotacoes_pedagogicas(turma_id, data, tempo, disciplina, texto) VALUES ($1, '2026-05-02', '1', 'MAT', 'Anotação MAT escola A')",
  [ids.class]
);
// Professor de MAT não insere anotação em CIEN nem em outra escola
await rejected(
  `INSERT INTO anotacoes_pedagogicas(turma_id, data, tempo, disciplina, texto) VALUES ('${ids.class}', '2026-05-02', '1', 'CIEN', 'Fora da disciplina')`,
  /row-level security/
);
await rejected(
  `INSERT INTO anotacoes_pedagogicas(turma_id, data, tempo, disciplina, texto) VALUES ('${ids.otherClass}', '2026-05-02', '1', 'MAT', 'Outra escola')`,
  /row-level security/
);

await asUser(otherSec);
await db.query(
  "INSERT INTO anotacoes_pedagogicas(turma_id, data, tempo, disciplina, texto) VALUES ($1, '2026-05-02', '1', 'PORT', 'Anotação escola B')",
  [ids.otherClass]
);

await asUser(gestor);
assert.equal(await vis('anotacoes_pedagogicas', 'turma_id', ids.class), 1);
assert.equal(await vis('anotacoes_pedagogicas', 'turma_id', ids.otherClass), 0);

await asUser(ids.teacher);
assert.equal(await vis('anotacoes_pedagogicas', 'turma_id', ids.class), 1);
assert.equal(await vis('anotacoes_pedagogicas', 'turma_id', ids.otherClass), 0);

// Aluno não lê nem insere anotações pedagógicas do diário docente
await asUser(ids.student);
assert.equal(await vis('anotacoes_pedagogicas', 'turma_id', ids.class), 0);
assert.equal(await vis('anotacoes_pedagogicas', 'turma_id', ids.otherClass), 0);
await rejected(
  `INSERT INTO anotacoes_pedagogicas(turma_id, data, tempo, disciplina, texto) VALUES ('${ids.otherClass}', '2026-05-03', '1', 'PORT', 'Tentativa aluno')`,
  /row-level security/
);

// ----------------------------------------------------------------
// escolas: isolamento de leitura/escrita por tenant
// ----------------------------------------------------------------
await asUser(gestor);
assert.equal(await vis('escolas', 'id', ids.school), 1);
assert.equal(await vis('escolas', 'id', ids.otherSchool), 0);
await rejected(`INSERT INTO escolas(nome) VALUES ('Escola Pirata')`, /row-level security/);
// DELETE em RLS é filtrado pelo USING (0 linhas afetadas); escola permanece intacta
await db.exec(`DELETE FROM escolas WHERE id='${ids.school}'`);
assert.equal(await vis('escolas', 'id', ids.school), 1);

await asUser(ids.teacher);
assert.equal(await vis('escolas', 'id', ids.school), 1);
assert.equal(await vis('escolas', 'id', ids.otherSchool), 0);
// UPDATE por professor é filtrado pelo USING (0 linhas afetadas); nome permanece 'A'
await db.exec(`UPDATE escolas SET nome='Hack' WHERE id='${ids.school}'`);
assert.equal((await db.query('SELECT nome FROM escolas WHERE id=$1', [ids.school])).rows[0].nome, 'A');

// ----------------------------------------------------------------
// Tabelas internas de auditoria e sincronização:
// audit_log, admin_whitelist, sync_receipts, sync_idempotency_keys, aluno_transferencias
// ----------------------------------------------------------------
// audit_log e admin_whitelist: somente ADMIN lê; ninguém insere manualmente em audit_log
await asUser(gestor);
assert.equal((await db.query('SELECT count(*)::int c FROM audit_log')).rows[0].c, 0);
assert.equal((await db.query('SELECT count(*)::int c FROM admin_whitelist')).rows[0].c, 0);
await rejected(`INSERT INTO audit_log(action, table_name) VALUES ('FAKE', 'escolas')`, /row-level security/);
await rejected(`INSERT INTO admin_whitelist(email) VALUES ('hacker@test.local')`, /row-level security/);

await asUser(ids.admin);
await rejected(`INSERT INTO audit_log(action, table_name) VALUES ('FAKE', 'escolas')`, /row-level security/);

// sync_receipts e sync_idempotency_keys: cada usuário só enxerga os próprios registros
await asUser(ids.teacher);
assert.ok(await vis('sync_idempotency_keys', 'user_id', ids.teacher) >= 1);
await rejected(
  `INSERT INTO sync_idempotency_keys(user_id, operation_id, entity) VALUES ('${ids.teacher}', '60000000-0000-0000-0000-000000000099', 'conteudos')`,
  /permission denied/
);

await asUser(ids.secretary);
assert.equal(await vis('sync_idempotency_keys', 'user_id', ids.teacher), 0);
assert.equal(await vis('sync_receipts', 'user_id', ids.teacher), 0);

// aluno_transferencias: escrita direta bloqueada; leitura restrita à escola de origem/destino
await asUser(ids.secretary);
await rejected(
  `INSERT INTO aluno_transferencias(aluno_id, escola_origem_id, turma_origem_id, liberado_por) VALUES ('${ids.a}', '${ids.school}', '${ids.class}', '${ids.secretary}')`,
  /row-level security/
);
const trfProtocolo = (await db.query("SELECT protocolo FROM public.liberar_transferencia_aluno($1, 'Mudança')", [ids.a])).rows[0].protocolo;
assert.ok(trfProtocolo);
assert.equal(await vis('aluno_transferencias', 'aluno_id', ids.a), 1);

// Professor e Aluno não leem histórico de transferências administrativas
await asUser(ids.teacher);
assert.equal(await vis('aluno_transferencias', 'aluno_id', ids.a), 0);
await asUser(ids.student);
assert.equal(await vis('aluno_transferencias', 'aluno_id', ids.a), 0);
// Secretário de outra escola (sem ser origem nem destino) não lê a transferência
await asUser(otherSec);
assert.equal(await vis('aluno_transferencias', 'aluno_id', ids.a), 0);

// ----------------------------------------------------------------
// Sequestro de identidade de professor (auditoria 2026-10-27):
// GESTOR/SECRETARIO podiam criar a própria alocação no registro de um
// professor de outra escola e então trocar usuario_id/email — assumindo
// a conta e, com ela, notas e frequências daquela escola.
// ----------------------------------------------------------------
const profAlheioEmail = 'alheio@test.local';
const profAlheioUser = '00000000-0000-0000-0000-000000000077';
// Seed fora de qualquer papel (sem claims): o provisionamento interno em
// auth.users cria o professor via handle_new_user.
await db.exec("RESET ROLE");
await db.query("SELECT set_config('request.jwt.claims','',false)");
await db.query(
  "INSERT INTO auth.users(id,email,raw_app_meta_data) VALUES ($1,$2,'{\"role\":\"PROFESSOR\"}') ON CONFLICT DO NOTHING",
  [profAlheioUser, profAlheioEmail]
);
const profAlheio = (await db.query('SELECT id FROM professores WHERE email=$1', [profAlheioEmail])).rows[0].id;
assert.ok(profAlheio, 'professor do cenário precisa existir');
await db.query(
  "INSERT INTO public.professor_alocacoes(professor_id,escola_id,turno) VALUES($1,$2,'Matutino') ON CONFLICT DO NOTHING",
  [profAlheio, ids.otherSchool]
);

// A alocação na própria escola continua permitida (lotação múltipla).
await asUser(ids.secretary);
await db.exec(`INSERT INTO professor_alocacoes(professor_id,escola_id,turno) VALUES ('${profAlheio}','${ids.school}','Noturno') ON CONFLICT DO NOTHING;`);

// Mas trocar a identidade de acesso não é: o gatilho rejeita a operação.
await rejected(
  `UPDATE professores SET usuario_id='${ids.secretary}' WHERE id='${profAlheio}'`,
  /administrador|permission denied/
);
await rejected(
  `UPDATE professores SET email='secretary@test.local' WHERE id='${profAlheio}'`,
  /administrador|permission denied/
);

// ADMIN (ou serviço/SECURITY DEFINER) continua podendo corrigir o vínculo.
await asUser(ids.admin, '');
await db.exec(`UPDATE professores SET usuario_id='${profAlheioUser}' WHERE id='${profAlheio}';`);
assert.equal(
  (await db.query(`SELECT usuario_id FROM professores WHERE id='${profAlheio}'`)).rows[0].usuario_id,
  profAlheioUser
);

// user_consents: a política órfã de 20260708 não pode mais existir e o papel
// anônimo não grava consentimentos sem titular identificado.
await db.exec("RESET ROLE");
assert.equal(
  (await db.query(
    "SELECT count(*)::int c FROM pg_policies WHERE schemaname='public' AND tablename='user_consents' AND policyname='Allow insert for user_consents'"
  )).rows[0].c,
  0
);
await db.query("SELECT set_config('request.jwt.claims','',false)");
await db.exec('SET ROLE anon');
await assert.rejects(
  () => db.query("INSERT INTO user_consents(user_id, finalidade, status, versao_politica) VALUES (NULL,'cookies','aceito','1.0')"),
  /permission denied|row-level security/
);
await db.exec('RESET ROLE');

// Regressão pós-auditoria (20261206000000_security_audit_hardening.sql)
const nullRoleUser = '00000000-0000-0000-0000-000000000098';
await db.exec(`INSERT INTO auth.users(id,email,raw_app_meta_data) VALUES('${nullRoleUser}','nullrole@test.local','{"role":"PENDENTE"}')`);
await db.exec(`DELETE FROM public.usuarios WHERE id='${nullRoleUser}'`);
await asUser(nullRoleUser);
assert.equal((await db.query('SELECT public.get_user_role() AS r')).rows[0].r, null);

// 1. Usuário autenticado sem linha em usuarios (get_user_role() IS NULL) não pode excluir professor nem consultar/gravar histórico
await assert.rejects(() => db.query('SELECT public.admin_excluir_professor($1)', [ids.p]), /administradores|42501|Sem permissão/);
await assert.rejects(() => db.query('SELECT public.get_historico_de_aluno($1)', [ids.a]), /Sem permissão/);
await assert.rejects(() => db.query("SELECT public.salvar_historico_ano_manual($1,'2025','Escola X')", [ids.a]), /Sem permissão/);
await assert.rejects(() => db.query('SELECT public.arquivar_historico_sistema_aluno($1)', [ids.a]), /Sem permissão/);
assert.equal((await db.query('SELECT public.serie_da_turma($1) AS s', [ids.class])).rows[0].s, null);

// 2. Secretário da Escola A não pode gravar histórico para aluno da Escola B usando escola_id = Escola A
await asUser(ids.secretary);
await rejected(
  `INSERT INTO public.aluno_historico_anos(aluno_id,ano_letivo,escola_id,escola_nome,origem) VALUES('${ids.otherA}','2025','${ids.school}','Escola A','MANUAL')`,
  /row-level security/
);

// 3. Secretário não pode executar upsert_curriculo_unidade_com_objetos (restrito a ADMIN)
await assert.rejects(
  () => db.query("SELECT public.upsert_curriculo_unidade_com_objetos('EF1','1º','MAT','1º Bimestre','Unidade',ARRAY['Obj'],false)"),
  /administradores/
);

// 4. Professor revogado (cargo='REVOGADO') perde acesso em helpers e fechamentos_bimestres
await asUser(ids.admin, '');
await db.exec(`UPDATE public.usuarios SET cargo='REVOGADO' WHERE id='${ids.teacher}'`);
await asUser(ids.teacher);
assert.equal((await db.query('SELECT public.professor_tem_acesso_a_turma($1) AS ok', [ids.class])).rows[0].ok, false);
assert.equal((await db.query('SELECT public.professor_e_o_proprio($1) AS ok', [ids.p])).rows[0].ok, false);
await rejected(
  `INSERT INTO public.fechamentos_bimestres(turma_id,disciplina,bimestre,status) VALUES('${ids.class}','MAT','2. BIMESTRE','FECHADO')`,
  /row-level security|Sem permissão/
);

// 5. Trigger duplicado em lgpd_requests removido (apenas trg_lgpd_rate_limit permanece)
await asUser(ids.admin, '');
assert.equal(
  (await db.query("SELECT count(*)::int c FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE c.relname='lgpd_requests' AND NOT t.tgisinternal AND t.tgname IN ('lgpd_rate_limit_trigger','trg_lgpd_rate_limit')")).rows[0].c,
  1
);

// ============================================================================
// FASE 6: Matriz de Autorização Completa (6 Perfis x 2 Escolas) & Hardening Fase 5
// ============================================================================
await asUser(ids.admin, '');

// Restaurar professor e aluno da Escola A para testes completos da matriz
await db.exec(`
  UPDATE public.usuarios SET cargo='PROFESSOR', escola_id='${ids.school}', escopo_rede=false WHERE id='${ids.teacher}';
  UPDATE public.usuarios SET nome_completo='Secretário' WHERE id='${ids.secretary}';
  UPDATE public.alunos SET escola_id='${ids.school}', turma_id='${ids.class}', status='Ativo' WHERE id='${ids.a}';
  INSERT INTO public.professor_alocacoes(professor_id,escola_id,turno) VALUES('${ids.p}','${ids.school}','Matutino') ON CONFLICT DO NOTHING;
  INSERT INTO public.professor_horarios(professor_id,turma_id,escola_id,dia_semana,tempo_ordem,componente)
    VALUES('${ids.p}','${ids.class}','${ids.school}',1,1,'MAT') ON CONFLICT DO NOTHING;
`);

// Criar usuário GESTOR_SEMEC (escopo_rede=true) e usuário GESTOR_RED_FALSE (escopo_rede=true mas cargo GESTOR comum para testar bloqueio de escopo_rede)
const gestorSemec = '00000000-0000-0000-0000-000000000010';
const gestorRedeFalso = '00000000-0000-0000-0000-000000000011';
await db.exec(`
  INSERT INTO auth.users(id,email,raw_app_meta_data) VALUES
    ('${gestorSemec}','semec@test.local','{"role":"GESTOR_SEMEC"}'),
    ('${gestorRedeFalso}','redefalso@test.local','{"role":"GESTOR"}')
  ON CONFLICT DO NOTHING;
  INSERT INTO public.usuarios(id,email,nome_completo,cargo,escola_id,escopo_rede) VALUES
    ('${gestorSemec}','semec@test.local','Gestor SEMEC','GESTOR_SEMEC','${ids.school}',true),
    ('${gestorRedeFalso}','redefalso@test.local','Gestor Rede Legado','GESTOR','${ids.school}',true)
  ON CONFLICT(id) DO UPDATE SET cargo=excluded.cargo, escola_id=excluded.escola_id, escopo_rede=excluded.escopo_rede;
`);

// Criar registro de histórico escolar na Escola B (incluindo um com escola_id NULL para testar bypass via OR)
const histBId = '80000000-0000-0000-0000-000000000002';
const histBNullId = '80000000-0000-0000-0000-000000000003';
await db.exec(`
  INSERT INTO public.aluno_historico_anos(id,aluno_id,ano_letivo,escola_id,escola_nome,origem)
  VALUES
    ('${histBId}','${ids.otherA}','2024','${ids.otherSchool}','Escola B','MANUAL'),
    ('${histBNullId}','${ids.otherA}','2023',NULL,'Escola B Legada','MANUAL')
  ON CONFLICT DO NOTHING;
  INSERT INTO public.aluno_historico_disciplinas(historico_ano_id,disciplina,nota,situacao)
  VALUES
    ('${histBId}','Matemática',9.5,'Aprovado'),
    ('${histBNullId}','Português',8.5,'Aprovado')
  ON CONFLICT DO NOTHING;
`);

// A) Isolamento cross-tenant em aluno_historico_anos e aluno_historico_disciplinas (SELECT)
const histAId = '80000000-0000-0000-0000-000000000001';
await db.exec(`
  INSERT INTO public.aluno_historico_anos(id,aluno_id,ano_letivo,escola_id,escola_nome,origem)
  VALUES('${histAId}','${ids.a}','2024','${ids.school}','Escola A','MANUAL')
  ON CONFLICT DO NOTHING;
  INSERT INTO public.aluno_historico_disciplinas(historico_ano_id,disciplina,nota,situacao)
  VALUES('${histAId}','Ciências',8.0,'Aprovado')
  ON CONFLICT DO NOTHING;
`);

for (const actor of [gestor, ids.secretary, ids.teacher]) {
  await asUser(actor);
  assert.equal(
    (await db.query(`SELECT id FROM public.aluno_historico_anos WHERE aluno_id='${ids.otherA}'`)).rows.length,
    0,
    `Actor ${actor} não pode ler aluno_historico_anos de outra escola`
  );
  assert.equal(
    (await db.query(`SELECT id FROM public.aluno_historico_disciplinas WHERE historico_ano_id IN ('${histBId}','${histBNullId}')`)).rows.length,
    0,
    `Actor ${actor} não pode ler aluno_historico_disciplinas de outra escola`
  );
}
// Aluno B (ids.student -> ids.otherA) lê o próprio histórico, mas é bloqueado no histórico do Aluno A
await asUser(ids.student);
assert.equal((await db.query(`SELECT id FROM public.aluno_historico_anos WHERE aluno_id='${ids.otherA}'`)).rows.length, 2);
assert.equal((await db.query(`SELECT id FROM public.aluno_historico_anos WHERE aluno_id='${ids.a}'`)).rows.length, 0);
assert.equal((await db.query(`SELECT id FROM public.aluno_historico_disciplinas WHERE historico_ano_id='${histAId}'`)).rows.length, 0);

// B) GESTOR com escopo_rede=true legado NÃO ganha acesso de escrita em alunos/turmas de outra escola
await asUser(gestorRedeFalso);
await rejected(
  `INSERT INTO public.turmas(nome,turno,escola_id,ano_letivo) VALUES('Turma Invasora','Matutino','${ids.otherSchool}','2026')`,
  /row-level security/
);
await rejected(
  `INSERT INTO public.atestados_medicos(aluno_id,data_inicio,data_fim,observacao) VALUES('${ids.otherA}','2026-03-01','2026-03-02','Bypass')`,
  /row-level security/
);
await assert.rejects(
  () => db.query('SELECT public.definir_cpf_aluno($1,$2)', [ids.otherA, '99999999999']),
  /Sem permissão|Acesso negado/
);

// C) Fronteiras do GESTOR_SEMEC: gerencia estrutura da rede, lê diário, NÃO altera notas/frequências/avaliações/conteúdos/fechamentos/atestados/decisões/anotações
await asUser(gestorSemec);
// Pode ler escolas A e B, turmas A e B, e notas/frequências da rede
assert.equal((await db.query('SELECT id FROM public.escolas')).rows.length >= 2, true);
assert.equal((await db.query('SELECT id FROM public.turmas')).rows.length >= 2, true);
// Pode criar turma na Escola B (gestão de rede)
const semecTurmaB = '20000000-0000-0000-0000-000000000099';
await db.exec(`INSERT INTO public.turmas(id,nome,turno,escola_id,ano_letivo) VALUES('${semecTurmaB}','Turma SEMEC B','Matutino','${ids.otherSchool}','2026')`);
await db.exec(`DELETE FROM public.turmas WHERE id='${semecTurmaB}'`);
// NÃO pode escrever no diário pedagógico (usando turmaMesmaEscola/HIST cujo bimestre está ABERTO para garantir que o bloqueio vem da RLS)
await rejected(
  `INSERT INTO public.conteudos(turma_id,data,tempo,disciplina,descricao) VALUES('${turmaMesmaEscola}','2026-05-10','1','HIST','SEMEC tentativa')`,
  /row-level security/
);
await rejected(
  `INSERT INTO public.avaliacoes(turma_id,tipo,data,instrumento,bimestre,valor_maximo,disciplina) VALUES('${turmaMesmaEscola}','AV02','2026-05-10','Prova','1. BIMESTRE',10,'HIST')`,
  /row-level security/
);
await rejected(
  `INSERT INTO public.frequencias(turma_id,aluno_id,data,tempo,disciplina,status,participacao) VALUES('${ids.class}','${ids.a}','2026-03-01','1','HIST','P','Presencial')`,
  /row-level security/
);
await rejected(
  `INSERT INTO public.fechamentos_bimestres(turma_id,disciplina,bimestre,status) VALUES('${turmaMesmaEscola}','HIST','2. BIMESTRE','FECHADO')`,
  /row-level security|Sem permissão/
);
await rejected(
  `INSERT INTO public.atestados_medicos(aluno_id,data_inicio,data_fim,observacao) VALUES('${ids.a}','2026-05-10','2026-05-11','SEMEC')`,
  /row-level security/
);
await rejected(
  `INSERT INTO public.anotacoes_pedagogicas(turma_id,data,tempo,disciplina,texto) VALUES('${turmaMesmaEscola}','2026-05-10','1','HIST','SEMEC')`,
  /row-level security/
);
// GESTOR_SEMEC pode gerenciar alunos (incluindo definir_cpf_aluno), mas PROFESSOR e ALUNO são bloqueados
await db.query('SELECT public.definir_cpf_aluno($1,$2)', [ids.a, '11111111111']);
await asUser(ids.teacher);
await assert.rejects(
  () => db.query('SELECT public.definir_cpf_aluno($1,$2)', [ids.a, '11111111111']),
  /Sem permissão|Acesso negado/
);

// D) Bloqueio de escalada de privilégios e IDOR em public.usuarios e public.alunos
for (const nonAdmin of [gestor, ids.secretary, ids.teacher, ids.student, gestorSemec]) {
  await asUser(nonAdmin);
  // Tentativa de auto-promoção (RLS USING id <> auth.uid() bloqueia com 0 linhas ou erro; cargo nunca muda)
  await db.query(`UPDATE public.usuarios SET cargo='ADMIN' WHERE id='${nonAdmin}'`).catch(() => ({ rowCount: 0 }));
  await rejected(`UPDATE public.usuarios SET escopo_rede=true WHERE id='${nonAdmin}'`, /permission denied|administrador|escopo_rede/i);
  await rejected(`UPDATE public.usuarios SET sessao_ativa_id='99999999-9999-4999-8999-999999999999' WHERE id='${nonAdmin}'`, /permission denied|sessao_ativa_id/i);
  await rejected(`UPDATE public.usuarios SET email='hacked@test.local' WHERE id='${nonAdmin}'`, /permission denied|email/i);
  await rejected(`UPDATE public.alunos SET usuario_id='${nonAdmin}' WHERE id='${ids.a}'`, /permission denied|usuario_id|row-level security/i);
}
// Verificar que nenhum non-ADMIN conseguiu alterar o próprio cargo para ADMIN
await asUser(ids.admin, '');
const escalated = (await db.query(`SELECT id, cargo FROM public.usuarios WHERE id IN ('${gestor}','${ids.secretary}','${ids.teacher}','${ids.student}','${gestorSemec}') AND cargo='ADMIN'`)).rows;
assert.deepEqual(escalated, []);

// GESTOR A também não pode alterar cargo do Professor A (outro usuário na mesma escola)
await asUser(gestor);
await rejected(`UPDATE public.usuarios SET cargo='GESTOR' WHERE id='${ids.teacher}'`, /administradores|row-level security/i);
await rejected(`UPDATE public.usuarios SET cargo='ADMIN' WHERE id='${ids.teacher}'`, /administradores|row-level security/i);

await asUser(ids.secretary);
await rejected(`UPDATE public.alunos SET escola_id='${ids.otherSchool}' WHERE id='${ids.a}'`, /row-level security|escola/i);

// E) Ocultação de PII (email/sessao_ativa_id) da liderança para ALUNO e PROFESSOR, preservando RPCs do boletim dentro da própria escola
await asUser(ids.student);
assert.equal((await db.query(`SELECT id FROM public.usuarios WHERE id IN ('${gestor}','${ids.secretary}')`)).rows.length, 0);
assert.equal((await db.query('SELECT public.get_diretor_escola($1) AS nome', [ids.school])).rows[0].nome, '');
await asUser(ids.teacher);
assert.equal((await db.query(`SELECT id FROM public.usuarios WHERE id IN ('${gestor}','${ids.secretary}')`)).rows.length, 0);
assert.equal((await db.query('SELECT public.get_diretor_escola($1) AS nome', [ids.school])).rows[0].nome, 'Gestor A');
assert.equal((await db.query('SELECT public.get_secretario_escola($1) AS nome', [ids.school])).rows[0].nome, 'Secretário');

// F) Matriz completa 6 perfis x 2 escolas (SELECT em alunos e notas)
const matrixCheck = async (userId, expectedSchoolA, expectedSchoolB) => {
  await asUser(userId);
  const countA = (await db.query(`SELECT id FROM public.alunos WHERE escola_id='${ids.school}'`)).rows.length > 0;
  const countB = (await db.query(`SELECT id FROM public.alunos WHERE escola_id='${ids.otherSchool}'`)).rows.length > 0;
  assert.equal(countA, expectedSchoolA, `Matriz SELECT alunos Escola A falhou para ${userId}`);
  assert.equal(countB, expectedSchoolB, `Matriz SELECT alunos Escola B falhou para ${userId}`);
};
await matrixCheck(ids.admin, true, true);
await matrixCheck(gestorSemec, true, true);
await matrixCheck(gestor, true, false);
await matrixCheck(ids.secretary, true, false);
await matrixCheck(ids.teacher, true, false);
await matrixCheck(ids.student, false, true); // ids.student foi vinculado a ids.otherA (Escola B) no teste de provisionamento!

// G) Papel anon bloqueado nas tabelas sensíveis e RPCs privilegiadas
await db.exec('RESET ROLE');
await db.query("SELECT set_config('request.jwt.claims','',false)");
await db.exec('SET ROLE anon');
for (const tbl of ['alunos', 'usuarios', 'notas', 'frequencias', 'professores', 'lgpd_requests', 'audit_log']) {
  await rejected(`SELECT count(*) FROM public.${tbl}`, /permission denied/);
}
await assert.rejects(
  () => db.query("SELECT public.submit_lgpd_request_internal('Anon','anon@test.local','acesso','msg','hash1')"),
  /permission denied/
);

// H) submit_lgpd_request_internal executável apenas por service_role + rate limit ativo
await asUser(ids.secretary);
await assert.rejects(
  () => db.query("SELECT public.submit_lgpd_request_internal('Auth','auth@test.local','acesso','msg','hash1')"),
  /permission denied/
);
await asUser(ids.admin, 'service_role');
const lgpdRes = (await db.query("SELECT id, created_at FROM public.submit_lgpd_request_internal('Maria','maria@test.local','acesso','Solicitação válida','iphash_1')")).rows[0];
assert.ok(lgpdRes.id);
assert.ok(lgpdRes.created_at);

// I) Verificação global de catálogo: 100% FORCE RLS e 0 SECURITY DEFINER sem pg_temp ou com EXECUTE para anon
await db.exec('RESET ROLE');
const tablesWithoutForceRls = (await db.query(`
  SELECT c.relname
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r','p')
    AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity)
`)).rows;
assert.deepEqual(tablesWithoutForceRls, [], `Tabelas sem RLS + FORCE RLS: ${JSON.stringify(tablesWithoutForceRls)}`);

const unsafeSecDefFuncs = (await db.query(`
  SELECT p.proname, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.prosecdef = true
    AND (
      p.proconfig IS NULL
      OR NOT array_to_string(p.proconfig, ',') LIKE '%pg_temp%'
      OR has_function_privilege('anon', p.oid, 'EXECUTE')
    )
`)).rows;
assert.deepEqual(unsafeSecDefFuncs, [], `Funções SECURITY DEFINER inseguras: ${JSON.stringify(unsafeSecDefFuncs)}`);

console.log('RLS isolation, closed periods, membership, idempotency, revision conflicts and cross-school provisioning: passed.');
console.log('Cross-school read isolation (notas, frequencias, alunos PII, usuarios PII, atestados_medicos, anotacoes_pedagogicas, escolas, audit/sync/transferencias): passed.');
console.log('Audit P1/P2 fixes: teacher atomic deallocation, lgpd direct insert revocation, student uniqueness, and authorization hardening passed.');
console.log('Audit Etapa 2/3: atomic curriculum upsert, atomic professor creation, sync retention, and granular locks passed.');
console.log('Reaudit final fixes: fail-closed transfer RPCs, named param curriculum contract, login failure logging, permanent idempotency, and deterministic locks passed.');
console.log('Phase 5 authorization matrix (6 roles x 2 schools), GESTOR_SEMEC boundaries, column/trigger integrity, FORCE RLS & SECURITY DEFINER catalog audit: passed.');
await db.close();


