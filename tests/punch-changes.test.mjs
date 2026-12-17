import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
test("solicitações de alteração: autorização, auditoria e aplicação atômica", async (t) => {
 const db = new PGlite(); t.after(() => db.close());
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE SCHEMA storage;
 CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,raw_user_meta_data jsonb DEFAULT '{}',raw_app_meta_data jsonb DEFAULT '{}');
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 GRANT USAGE ON SCHEMA public,auth,storage TO anon,authenticated;
 GRANT EXECUTE ON FUNCTION auth.uid() TO anon,authenticated;
 CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text,name text);
 ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
 GRANT SELECT,INSERT,UPDATE,DELETE ON storage.objects TO anon,authenticated;
 CREATE FUNCTION storage.foldername(text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT string_to_array($1,'/') $$;`);
  const migrations = [
    "20260916141314_create_time_clock_schema.sql",
    "20260916142432_fix_rls_recursion_and_self_insert.sql",
    "20260921120000_secure_time_clock.sql",
    "20260923100000_driver_portal.sql",
    "20261007150000_punch_change_requests.sql",
    "20261013203000_admin_own_adjustment.sql",
    "20261014120000_simple_punch_requests.sql",
    "20261014150000_work_calendar.sql",
  ];
  for (const f of migrations)
    await db.exec(
      readFileSync(
        new URL("../supabase/migrations/" + f, import.meta.url),
        "utf8",
      ),
    );

 const [emp,other,admin,admin2,inactive,driver] = Array.from({length:6},()=>randomUUID());
 for (const [i,id] of [emp,other,admin,admin2,inactive,driver].entries()) {
   await db.query("INSERT INTO auth.users(id,email) VALUES($1,$2)",[id,`p${i}@example.test`]);
 }
 await db.query("UPDATE profiles SET active=true,attendance_start='2000-01-01' WHERE id<>$1",[inactive]);
 await db.query("UPDATE profiles SET role='admin' WHERE id=ANY($1::uuid[])",[[admin,admin2]]);
 await db.query("UPDATE profiles SET account_kind='driver' WHERE id=$1",[driver]);
 const run=(id,sql,args=[])=>db.transaction(async tx=>{
   await tx.exec('SET LOCAL ROLE authenticated');
   await tx.query("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);
   return tx.query(sql,args);
 });
 const reject=(id,sql,args=[])=>assert.rejects(()=>run(id,sql,args));
 const add=async (user,day='2026-01-05',type='entry_1',time='08:00')=>(await db.query(
   "INSERT INTO time_entries(user_id,type,timestamp) VALUES($1,$2,$3) RETURNING *",[user,type,`${day}T${time}:00-03:00`])).rows[0];
 const request=(user,e,time='08:15',id=randomUUID())=>run(user,
   "SELECT * FROM clock_request_change($1,$2,$3,'Solicito corrigir meu horário')",[id,e.id,`2026-01-05T${time}:00-03:00`]);
 const review=(user,id,status='approved')=>run(user,"SELECT * FROM clock_review_change($1,$2,'Conferido pelo responsável')",[id,status]);
 const entry=await add(emp); const own=await add(admin); const dentry=await add(driver);
 let req;
 await t.test('permissão de exportação consulta coordenador ativo no banco',async()=>{
   for (const id of [emp, other, inactive, driver]) {
     assert.equal((await run(id,'SELECT public.is_admin() AS allowed')).rows[0].allowed,false);
   }
   assert.equal((await run(admin,'SELECT public.is_admin() AS allowed')).rows[0].allowed,true);
   await db.query('UPDATE profiles SET active=false WHERE id=$1',[admin2]);
   assert.equal((await run(admin2,'SELECT public.is_admin() AS allowed')).rows[0].allowed,false);
   await db.query('UPDATE profiles SET active=true WHERE id=$1',[admin2]);
 });
 await t.test('solicitar mantém a marcação original e permite reenvio idempotente',async()=>{
   const id=randomUUID(); req=(await request(emp,entry,'08:15',id)).rows[0];
   assert.equal(req.status,'pending');
   assert.equal(new Date((await db.query('SELECT timestamp FROM time_entries WHERE id=$1',[entry.id])).rows[0].timestamp).getTime(),new Date(entry.timestamp).getTime());
   assert.equal((await request(emp,entry,'08:15',id)).rows[0].id,id);
   await assert.rejects(()=>request(emp,entry,'08:16',id));
   await assert.rejects(()=>request(emp,entry,'08:20'));
 });
 await t.test('titularidade, conta ativa, dia, futuro, sem mudança e justificativa',async()=>{
   await assert.rejects(()=>request(other,entry));
   await assert.rejects(()=>request(inactive,entry));
   for (const timestamp of ['2099-01-05T08:00-03:00','2026-01-06T08:00-03:00','2026-01-05T08:00-03:00','infinity','-infinity'])
     await reject(emp,"SELECT clock_request_change($1,$2,$3,'Pedido de teste')",[randomUUID(),entry.id,timestamp]);
   await reject(emp,"SELECT clock_request_change($1,$2,'2026-01-05T08:15-03:00','  ')",[randomUUID(),entry.id]);
 });
 await t.test('RLS e bloqueio de escrita direta para funcionários e administradores',async()=>{
   assert.equal((await run(other,'SELECT * FROM punch_change_requests')).rows.length,0);
   assert.equal((await run(emp,'SELECT * FROM punch_change_requests')).rows.length,1);
   assert.equal((await run(admin,'SELECT * FROM punch_change_requests')).rows.length,1);
   assert.equal((await run(inactive,'SELECT * FROM punch_change_requests')).rows.length,0);
   for (const id of [emp,admin]) {
     await reject(id,"UPDATE punch_change_requests SET status='approved'");
     await reject(id,'DELETE FROM punch_change_requests');
     await reject(id,"INSERT INTO punch_change_requests SELECT * FROM punch_change_requests");
   }
   await assert.rejects(()=>review(emp,req.id));
   await assert.rejects(()=>db.transaction(async tx=>{await tx.exec('SET LOCAL ROLE anon');await tx.exec('SELECT * FROM punch_change_requests');}));
 });
 await t.test('aprovação aplica horário e audita antes/depois; repetição não duplica',async()=>{
   await review(admin,req.id); await review(admin,req.id);
   const e=(await db.query('SELECT * FROM time_entries WHERE id=$1',[entry.id])).rows[0];
   assert.equal(new Date(e.timestamp).toISOString(),'2026-01-05T11:15:00.000Z');assert.equal(e.edited_by,admin);
   const a=(await db.query("SELECT * FROM audit_events WHERE entity_id=$1 AND action='adjust'",[entry.id])).rows;
   assert.equal(a.length,1);assert.equal(new Date(a[0].before_data.timestamp).getTime(),new Date(entry.timestamp).getTime());
   assert.equal((await db.query("SELECT * FROM audit_events WHERE entity_id=$1 AND action='review_change'",[req.id])).rows.length,1);
   await assert.rejects(()=>review(admin2,req.id));
   await assert.rejects(()=>review(admin,req.id,'rejected'));
 });
 await t.test('recusa mantém marcação e possibilita novo pedido',async()=>{
   const fresh=(await db.query('SELECT * FROM time_entries WHERE id=$1',[entry.id])).rows[0];
   const r=(await request(emp,fresh,'08:20')).rows[0];await review(admin,r.id,'rejected');
   assert.equal(new Date((await db.query('SELECT timestamp FROM time_entries WHERE id=$1',[entry.id])).rows[0].timestamp).getTime(),new Date(fresh.timestamp).getTime());
   const again=(await request(emp,fresh,'08:25')).rows[0];assert.equal(again.status,'pending');
   await review(admin,again.id,'rejected');
 });
 await t.test('administrador ajusta o próprio ponto com motivo opcional e histórico; ajuste direto continua disponível',async()=>{
   const r=(await request(admin,own)).rows[0];
   await review(admin2,r.id);
   await run(admin,"SELECT clock_adjust($1,$2,'2026-01-05T08:20-03:00','entry_1','',false)",[admin,own.id]);
   const audit=(await db.query("SELECT * FROM audit_events WHERE entity_id=$1 AND actor_id=$2 AND action='adjust'",[own.id,admin])).rows;
   assert.equal(audit.length,1);assert.equal(audit[0].reason,'');assert.equal(audit[0].subject_id,admin);
   assert.equal(new Date(audit[0].before_data.timestamp).toISOString(),'2026-01-05T11:15:00.000Z');
   assert.equal(new Date(audit[0].after_data.timestamp).toISOString(),'2026-01-05T11:20:00.000Z');
   await reject(emp,"SELECT clock_adjust($1,$2,'2026-01-05T08:25-03:00','entry_1','Tentativa indevida',false)",[emp,entry.id]);
   await reject(admin,"SELECT clock_adjust($1,NULL,'2026-01-05T08:10-03:00','exit_1','Ordem incorreta',false)",[admin]);
   await reject(admin,"SELECT clock_adjust($1,NULL,'2099-01-05T08:30-03:00','exit_1','Horário futuro',false)",[admin]);
   const added=(await run(admin,"SELECT * FROM clock_adjust($1,NULL,'2026-01-05T12:00-03:00','exit_1',NULL,false)",[admin])).rows[0];
   await run(admin,"SELECT clock_adjust($1,$2,NULL,NULL,'ok',true)",[admin,added.id]);
   assert.ok((await db.query('SELECT voided_at FROM time_entries WHERE id=$1',[added.id])).rows[0].voided_at);
   await db.query('UPDATE profiles SET active=false WHERE id=$1',[admin]);
   await reject(admin,"SELECT clock_adjust($1,$2,'2026-01-05T08:25-03:00','entry_1','Conta inativa',false)",[admin,own.id]);
   await db.query('UPDATE profiles SET active=true WHERE id=$1',[admin]);
 });
 await t.test('motorista também pode solicitar correção',async()=>{
   const r=(await request(driver,dentry)).rows[0];await review(admin,r.id);
   assert.equal((await run(driver,'SELECT * FROM punch_change_requests')).rows.length,1);
 });
 await t.test('pedido desatualizado não sobrescreve ajuste feito depois',async()=>{
   const fresh=(await db.query('SELECT * FROM time_entries WHERE id=$1',[entry.id])).rows[0];
   const r=(await request(emp,fresh,'08:25')).rows[0];
   await run(admin,"SELECT clock_adjust($1,$2,'2026-01-05T08:30-03:00','entry_1','Outro ajuste posterior',false)",[emp,entry.id]);
   assert.equal((await db.query('SELECT status FROM punch_change_requests WHERE id=$1',[r.id])).rows[0].status,'pending');
   await review(admin,r.id,'rejected');
 });
 await t.test('sequência validada na solicitação e novamente na aprovação',async()=>{
   const fresh=(await db.query('SELECT * FROM time_entries WHERE id=$1',[entry.id])).rows[0];
   const r=(await request(emp,fresh,'09:00')).rows[0];
   await add(emp,'2026-01-05','exit_1','08:45');
   await review(admin,r.id,'rejected');
   await assert.rejects(()=>request(emp,fresh,'09:00'));
 });
 await t.test('cancelamento e inativação bloqueiam aprovação sem alteração parcial',async()=>{
   const r=(await request(driver,(await db.query('SELECT * FROM time_entries WHERE id=$1',[dentry.id])).rows[0],'08:20')).rows[0];
   await db.query('UPDATE profiles SET active=false WHERE id=$1',[driver]);
   await db.query('UPDATE profiles SET active=true WHERE id=$1',[driver]);
   await run(admin,"SELECT clock_adjust($1,$2,NULL,NULL,'Cancelamento posterior',true)",[driver,dentry.id]);
   await review(admin,r.id,'rejected');
 });
 const missing=(user,day='2026-02-02',type='entry_1',time='08:00',id=randomUUID(),reason='Esqueci de registrar o ponto')=>run(user,
   "SELECT * FROM clock_request_missing($1,$2,$3,$4)",[id,`${day}T${time}:00-03:00`,type,reason]);
 await t.test('ponto esquecido cria pedido sem marcar; aprovação sem parecer insere apenas uma vez',async()=>{
   const id=randomUUID(); const r=(await missing(emp,undefined,undefined,undefined,id)).rows[0];
   assert.equal(r.request_kind,'missing');assert.equal(r.entry_id,null);
   assert.equal((await db.query("SELECT * FROM time_entries WHERE user_id=$1 AND timestamp='2026-02-02T08:00-03:00'",[emp])).rows.length,0);
   assert.equal((await missing(emp,undefined,undefined,undefined,id)).rows[0].id,id);
   await assert.rejects(()=>missing(emp));
   await assert.rejects(()=>missing(other,undefined,undefined,undefined,id));
   await assert.rejects(()=>missing(emp,'2026-02-02','entry_1','08:01',id));
   await assert.rejects(()=>review(emp,id));
   await run(admin,"SELECT clock_review_change($1,'approved',NULL)",[id]);
   await run(admin,"SELECT clock_review_change($1,'approved','')",[id]);
   const e=(await db.query("SELECT * FROM time_entries WHERE user_id=$1 AND timestamp='2026-02-02T08:00-03:00'",[emp])).rows;
   assert.equal(e.length,1);assert.equal(e[0].edited_by,admin);
   assert.equal((await db.query("SELECT * FROM audit_events WHERE entity_id=$1 AND action='add'",[e[0].id])).rows.length,1);
 });
 await t.test('ponto esquecido valida obrigatórios, conta, início, futuro, duplicidade e sequência',async()=>{
   await assert.rejects(()=>missing(inactive));
   await assert.rejects(()=>missing(emp,'1999-01-01'));
   await assert.rejects(()=>missing(emp,'2099-01-01'));
   await assert.rejects(()=>missing(emp,'2026-02-03','invalido'));
   await assert.rejects(()=>missing(emp,'2026-02-03','entry_1','08:00',randomUUID(),''));
   await assert.rejects(()=>missing(emp,'2026-02-02','entry_1'));
   await assert.rejects(()=>missing(emp,'2026-02-02','exit_1','07:00'));
   for(const value of ['infinity','-infinity',null]) await reject(emp,"SELECT clock_request_missing($1,$2,'entry_1','Ponto esquecido')",[randomUUID(),value]);
 });
 await t.test('recusa não cria ponto; duplicidade e conflito posterior bloqueiam aprovação atomicamente',async()=>{
   const r=(await missing(emp,'2026-02-03')).rows[0];
   await run(admin,"SELECT clock_review_change($1,'rejected','')",[r.id]);
   assert.equal((await db.query("SELECT * FROM time_entries WHERE user_id=$1 AND timestamp='2026-02-03T08:00-03:00'",[emp])).rows.length,0);
   const again=(await missing(emp,'2026-02-03')).rows[0];
   await add(emp,'2026-02-03'); await assert.rejects(()=>review(admin,again.id));
   assert.equal((await db.query('SELECT status FROM punch_change_requests WHERE id=$1',[again.id])).rows[0].status,'pending');
   const conflict=(await missing(emp,'2026-02-04','exit_1','12:00')).rows[0];
   await add(emp,'2026-02-04','entry_1','13:00');await assert.rejects(()=>review(admin,conflict.id));
   assert.equal((await db.query('SELECT status FROM punch_change_requests WHERE id=$1',[conflict.id])).rows[0].status,'pending');
 });
 await t.test('motorista solicita dia sem nenhuma marcação e coordenador inativo não aprova',async()=>{
   const r=(await missing(driver,'2026-02-05')).rows[0];
   await db.query('UPDATE profiles SET active=false WHERE id=$1',[admin]);
   await assert.rejects(()=>review(admin,r.id));
   await db.query('UPDATE profiles SET active=true WHERE id=$1',[admin]);
   await db.query('UPDATE profiles SET active=false WHERE id=$1',[driver]);
   await assert.rejects(()=>review(admin,r.id));
   await db.query('UPDATE profiles SET active=true WHERE id=$1',[driver]);
   await review(admin,r.id);
 });
 await t.test('coordenador resolve pedido próprio antigo sem outro aprovador; parecer curto aceito',async()=>{
   const r=(await missing(admin,'2026-02-06')).rows[0];
   await run(admin,"SELECT clock_review_change($1,'approved','ok')",[r.id]);
   assert.equal((await db.query('SELECT reviewed_by FROM punch_change_requests WHERE id=$1',[r.id])).rows[0].reviewed_by,admin);
 });
 await t.test('parecer de ocorrência opcional; descrição obrigatória só para colaborador',async()=>{
   await reject(emp,"SELECT clock_occurrence($1,'2026-02-06','forgotten_punch','',NULL)",[randomUUID()]);
   const r=(await run(emp,"SELECT * FROM clock_occurrence($1,'2026-02-06','forgotten_punch','Documento em análise',NULL)",[randomUUID()])).rows[0];
   await run(admin,"SELECT clock_review($1,'approved','')",[r.id]);
   await run(admin,"SELECT clock_occurrence($1,'2026-02-06','forgotten_punch','',NULL)",[randomUUID()]);
 });
 await t.test('calendário: somente coordenador ativo cadastra; RLS individual e cancelamento auditado',async()=>{
   const id=randomUUID();const args=[id,emp,'2026-12-28','2027-01-03','off','Recesso',0,''];
   const sql='SELECT * FROM clock_calendar_save($1,$2,$3,$4,$5,$6,$7,$8)';
   await reject(emp,sql,args);await run(admin,sql,args);await run(admin,sql,args);
   assert.equal((await run(emp,'SELECT * FROM work_calendar WHERE id=$1',[id])).rows.length,1);
   assert.equal((await run(other,'SELECT * FROM work_calendar WHERE id=$1',[id])).rows.length,0);
   await reject(emp,'UPDATE work_calendar SET cancelled_at=now()');
   await reject(admin,'DELETE FROM work_calendar');
   await reject(emp,'SELECT clock_calendar_cancel($1)',[id]);
   await db.query('UPDATE profiles SET active=false WHERE id=$1',[admin]);await reject(admin,'SELECT clock_calendar_cancel($1)',[id]);
   await db.query('UPDATE profiles SET active=true WHERE id=$1',[admin]);
   await run(admin,'SELECT clock_calendar_cancel($1)',[id]);await run(admin,'SELECT clock_calendar_cancel($1)',[id]);
   assert.equal((await db.query("SELECT * FROM audit_events WHERE entity_id=$1 AND action='calendar_cancel'",[id])).rows.length,1);
   await reject(admin,sql,args);
 });
 await t.test('calendário valida limites e reaplicação não reativa feriado cancelado',async()=>{
   for(const args of [[randomUUID(),null,'2026-01-02','2026-01-01','off','',0,''],[randomUUID(),null,'2026-01-01','2026-01-01','credit','',0,''],[randomUUID(),null,'2026-01-01','2026-01-01','credit','',1441,'']]) await reject(admin,'SELECT clock_calendar_save($1,$2,$3,$4,$5,$6,$7,$8)',args);
   const id='20260000-0000-4000-8000-000000000001';await run(admin,'SELECT clock_calendar_cancel($1)',[id]);
   await db.exec(readFileSync(new URL('../supabase/migrations/20261014150000_work_calendar.sql',import.meta.url),'utf8'));
   assert.ok((await db.query('SELECT cancelled_at FROM work_calendar WHERE id=$1',[id])).rows[0].cancelled_at);
 });
 await t.test('reaplicar migração preserva dados e permissões',async()=>{
   const count=(await db.query('SELECT count(*) AS n FROM punch_change_requests')).rows[0].n;
   await db.exec(readFileSync(new URL('../supabase/migrations/20261014120000_simple_punch_requests.sql',import.meta.url),'utf8'));
   assert.equal((await db.query('SELECT count(*) AS n FROM punch_change_requests')).rows[0].n,count);
   await reject(emp,"UPDATE punch_change_requests SET status='approved'");
 });
});
