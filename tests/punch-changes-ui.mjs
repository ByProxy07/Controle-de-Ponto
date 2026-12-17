// Interface com API simulada. Nenhuma requisição alcança o Supabase real.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
const temporaryExport = process.env.VITE_EMPLOYEE_EXPORT === 'true';
const port = 4175;
const server = spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'],{
  stdio:'ignore',env:{...process.env,VITE_SUPABASE_URL:'https://clock-test.supabase.co',VITE_SUPABASE_ANON_KEY:'sb_publishable_test_only'}
});
let browser;
const users = [
 {id:'10000000-0000-0000-0000-000000000001',name:'Coordenador Teste',role:'admin',account_kind:'team'},
 {id:'10000000-0000-0000-0000-000000000002',name:'Colaborador Teste',role:'employee',account_kind:'team'},
 {id:'10000000-0000-0000-0000-000000000003',name:'Motorista Teste',role:'employee',account_kind:'driver'},
].map(p=>({...p,email:`${p.id}@example.test`,active:true,attendance_start:'2000-01-01',job_title:'Teste',work_schedule:{daily_target_minutes:528},created_at:'2026-01-01T00:00:00Z'}));
const entries=users.map((u,i)=>({id:`20000000-0000-0000-0000-00000000000${i+1}`,user_id:u.id,type:'entry_1',timestamp:'2026-01-05T11:00:00Z',created_at:'2026-01-05T11:00:00Z'}));
const calendar=[]; const items=[]; const calls=[]; const errors=[]; let failSend=true;
async function pageFor(user,mobile=false){
 const ctx=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1280,height:900}});
 await ctx.addInitScript(({user})=>localStorage.setItem('sb-clock-test-auth-token',JSON.stringify({access_token:'mock-token',refresh_token:'mock-refresh',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,token_type:'bearer',user:{id:user.id,email:user.email,aud:'authenticated',role:'authenticated'}})),{user});
 await ctx.addInitScript(() => Object.defineProperty(globalThis.crypto, 'randomUUID', {value: undefined, configurable: true}));
 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url());if(u.hostname==='127.0.0.1')return route.continue();
  const done=(data,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
  if(u.pathname==='/auth/v1/user')return done({id:user.id,email:user.email,aud:'authenticated',role:'authenticated'});
  if(u.pathname.startsWith('/rest/v1/rpc/')){
   const name=u.pathname.split('/').at(-1),args=route.request().postDataJSON();
   if(name==='is_admin') return done(user.role==='admin' && user.active);
   if(name==='is_active') return done(user.active);
   calls.push({name,args,user:user.id});
   if(name==='clock_request_change'){
    if(failSend){failSend=false;return done({message:'Falha simulada: tente novamente'},503);}
    const e=entries.find(e=>e.id===args.p_entry);
    const item={id:args.p_id,user_id:user.id,entry_id:e.id,original_timestamp:e.timestamp,original_type:e.type,requested_timestamp:args.p_timestamp,reason:args.p_reason,status:'pending',created_at:new Date().toISOString()};
    items.push(item);return done(item);
   }
   if(name==='clock_request_missing'){
    const item={id:args.p_id,user_id:user.id,entry_id:null,request_kind:'missing',original_timestamp:null,original_type:args.p_type,requested_type:args.p_type,requested_timestamp:args.p_timestamp,reason:args.p_reason,status:'pending',created_at:new Date().toISOString()};
    items.push(item);return done(item);
   }
   if(name==='clock_calendar_save') {const r={id:args.p_id,user_id:args.p_user,start_date:args.p_start,end_date:args.p_end,kind:args.p_kind,title:args.p_title,minutes:args.p_minutes,source:args.p_source,cancelled_at:null};calendar.push(r);return done(r);}
   if(name==='clock_calendar_cancel') {calendar.find(r=>r.id===args.p_id).cancelled_at=new Date().toISOString();return done(null);}
   if(name==='clock_adjust'){
    if(args.p_entry){const e=entries.find(e=>e.id===args.p_entry);e.timestamp=args.p_timestamp;}
    else entries.push({id:'added-'+entries.length,user_id:args.p_user,type:args.p_type,timestamp:args.p_timestamp});
    return done({});
   }
   if(name==='clock_review_change'){
    const r=items.find(r=>r.id===args.p_id);r.status=args.p_status;r.review_notes=args.p_notes;r.reviewed_by=user.id;r.reviewed_at=new Date().toISOString();
    if(r.status==='approved'){if(r.request_kind==='missing'){entries.push({id:'approved-'+entries.length,user_id:r.user_id,type:r.requested_type,timestamp:r.requested_timestamp});}else{const e=entries.find(e=>e.id===r.entry_id);e.timestamp=r.requested_timestamp;e.edited_at=r.reviewed_at;}}
    return done(r);
   }
   return done({message:'RPC inesperada'},400);
  }
  if(u.pathname.endsWith('/profiles')){const id=u.searchParams.get('id')?.replace('eq.','');return done(id?users.find(p=>p.id===id):users);}
  if(u.pathname.endsWith('/time_entries')){let rows=entries;const id=u.searchParams.get('user_id')?.replace('eq.','');if(id)rows=rows.filter(e=>e.user_id===id);return done(rows);}
  if(u.pathname.endsWith('/punch_change_requests'))return done(user.role==='admin'?items:items.filter(r=>r.user_id===user.id));
  if(u.pathname.endsWith('/work_calendar'))return done(calendar.filter(r=>user.role==='admin'||!r.user_id||r.user_id===user.id));
  if(u.pathname.endsWith('/occurrences')||u.pathname.endsWith('/audit_events'))return done([]);
  return done({message:'Requisição externa bloqueada'},400);
 });
 await page.goto(`http://127.0.0.1:${port}${mobile?'/motoristas':''}`);
 return page;
}
try{
 for(let i=0;i<100;i++){try{if((await fetch(`http://127.0.0.1:${port}`)).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 browser=await chromium.launch({headless:true,...(process.env.CLOCK_TEST_BROWSER?{executablePath:process.env.CLOCK_TEST_BROWSER}:{}),args:['--no-sandbox','--disable-dev-shm-usage']});
 const emp=await pageFor(users[1]);
 await emp.getByRole('button',{name:'Minhas marcações',exact:true}).click();
 assert.equal(await emp.getByRole('button',{name:/Imprimir|Espelho mensal|Coordenador/}).count(),0);
 assert.equal(await emp.getByRole('button',{name:'Exportar Excel',exact:true}).count(),temporaryExport ? 1 : 0);
 const denied = await emp.evaluate(async () => {
   const {exportReport} = await import('/src/lib/excelExport.ts');
   try { await exportReport([{id:'fake',role:'admin',active:true}], [], '2026-01', []); return ''; }
   catch (error) { return error.message; }
 });
 assert.match(denied, temporaryExport ? /somente sua própria planilha/ : /Somente coordenadores ativos/);
 if (temporaryExport) {
   const downloaded = emp.waitForEvent('download');
   await emp.getByRole('button',{name:'Exportar Excel',exact:true}).click();
   const workbook = new ExcelJS.Workbook();
   await workbook.xlsx.readFile(await (await downloaded).path());
   assert.equal(workbook.getWorksheet('FOLHA DE PONTO').getCell('C7').value,users[1].name);
   assert.equal(workbook.getWorksheet('FOLHA DE PONTO').sheetProtection, undefined);
   users[1].active=false;
   const inactive = await emp.evaluate(async (id) => {
     const {exportReport}=await import('/src/lib/excelExport.ts');
     try { await exportReport([{id}],[],'2026-12',[]);return ''; } catch(e) {return e.message;}
   },users[1].id);
   assert.match(inactive,/conta ativa/);
   users[1].active=true;
 }
 await emp.getByRole('button',{name:'Ajustar / ponto esquecido',exact:true}).click();
 await emp.getByLabel('Data da marcação').fill('2026-01-05');
 await emp.getByLabel('Marcação que deseja corrigir').selectOption(entries[1].id);
 await emp.getByLabel('Novo horário solicitado').fill('08:15');
 await emp.getByLabel('Justificativa obrigatória').fill('Registro realizado depois da chegada. Solicito conferência.');
 await emp.getByRole('button',{name:'Enviar solicitação'}).click();
 await emp.getByText('Falha simulada: tente novamente',{exact:true}).waitFor();
 await emp.getByRole('button',{name:'Enviar solicitação'}).click();
 await emp.getByText('Pedido enviado para aprovação do coordenador.').waitFor();
 assert.equal(calls[0].args.p_id,calls[1].args.p_id);assert.equal(entries[1].timestamp,'2026-01-05T11:00:00Z');
 await emp.screenshot({path:'employee-change.png',fullPage:true});
 const admin=await pageFor(users[0]);
 await admin.getByRole('button',{name:'Pedidos de ponto',exact:true}).click();
 await admin.getByLabel('Mês',{exact:true}).fill('2026-01');
 await admin.getByRole('button',{name:'Aprovar alteração',exact:true}).click();
 await admin.getByLabel('Parecer (opcional)').fill('Horário confirmado com a equipe.');
 await admin.getByRole('button',{name:'Confirmar decisão'}).click();
 await admin.getByText('Pedido aprovado e ponto atualizado.').waitFor();
 await admin.getByLabel('Situação do pedido').selectOption('all');
 await admin.locator('article p').filter({hasText:'· Aprovada'}).waitFor();
 await admin.screenshot({path:'admin-change.png',fullPage:true});
 await emp.getByRole('button',{name:'Atualizar pedidos'}).click();
 await emp.getByText('Parecer: Horário confirmado com a equipe.').waitFor();
 await emp.getByRole('button',{name:'Minhas marcações',exact:true}).click();
 await emp.getByLabel('Mês',{exact:true}).fill('2026-01');
 await emp.getByRole('cell',{name:'08:15',exact:true}).waitFor();
 // Pedidos próprios antigos podem ser resolvidos pelo coordenador.
 items.push({id:'30000000-0000-0000-0000-000000000001',user_id:users[0].id,entry_id:entries[0].id,original_timestamp:entries[0].timestamp,original_type:'entry_1',requested_timestamp:'2026-01-05T11:15:00Z',reason:'Pedido próprio do administrador',status:'pending',created_at:new Date().toISOString()});
 await admin.getByRole('button',{name:'Atualizar pedidos'}).click();
 const ownArticle=admin.locator('article').filter({hasText:'Pedido próprio do administrador'});
 await ownArticle.getByRole('button',{name:'Aprovar alteração'}).click();
 await admin.getByRole('button',{name:'Confirmar decisão'}).click();
 await admin.getByText('Pedido aprovado e ponto atualizado.').waitFor();
 await admin.getByRole('button',{name:'Marcações',exact:true}).click();
 const ownRow=admin.getByRole('row').filter({hasText:'Coordenador Teste'});
 await ownRow.getByRole('button',{name:'Revisar',exact:true}).click();
 await admin.getByRole('dialog').waitFor();
 assert.equal(await admin.getByRole('dialog').locator('select').first().inputValue(),users[0].id);
 await admin.getByRole('dialog').getByRole('button',{name:'Salvar',exact:true}).click();
 await admin.getByText('Marcação salva.',{exact:true}).waitFor();
 assert.equal(calls.at(-1).name,'clock_adjust');assert.equal(calls.at(-1).args.p_reason,'');
 assert.equal(await admin.getByRole('button',{name:'Histórico de alterações'}).count(),0);
 // Colaborador solicita dia anterior sem marcações; aprovação sem parecer.
 await emp.getByRole('button',{name:'Ajustar / ponto esquecido',exact:true}).click();
 await emp.getByLabel('O que deseja fazer?').selectOption('missing');
 await emp.getByLabel('Data da marcação').fill('2026-01-06');
 await emp.getByLabel('Marcação esquecida').selectOption('exit_2');
 await emp.getByLabel('Novo horário solicitado').fill('18:00');
 assert.equal(await emp.getByRole('button',{name:'Enviar solicitação',exact:true}).isDisabled(),true);
 await emp.getByLabel('Justificativa obrigatória').fill('Esqueci a saída do expediente.');
 await emp.getByRole('button',{name:'Enviar solicitação',exact:true}).click();
 await emp.getByText('Pedido enviado para aprovação do coordenador.').waitFor();
 assert.equal(entries.filter(e=>e.timestamp==='2026-01-06T18:00:00-03:00').length,0);
 await admin.getByRole('button',{name:'Pedidos de ponto',exact:true}).click();
 const missingArticle=admin.locator('article').filter({hasText:'Esqueci a saída do expediente.'});
 await missingArticle.getByRole('button',{name:'Aprovar alteração'}).click();
 await admin.getByRole('button',{name:'Confirmar decisão'}).click();
 await admin.getByText('Pedido aprovado e ponto atualizado.').waitFor();
 assert.equal(entries.filter(e=>e.timestamp==='2026-01-06T18:00:00-03:00').length,1);
 // Coordenador usa Meu ponto sem solicitação ou justificativa.
 await admin.getByRole('button',{name:'Meu ponto',exact:true}).click();
 await admin.getByRole('button',{name:'Ajustar meu ponto',exact:true}).click();
 await admin.getByLabel('O que deseja fazer?').selectOption('missing');
 await admin.getByLabel('Data da marcação').fill('2026-01-07');
 await admin.getByLabel('Novo horário solicitado').fill('08:00');
 await admin.getByRole('button',{name:'Salvar marcação',exact:true}).click();
 await admin.getByText('Marcação salva.',{exact:true}).waitFor();
 assert.equal(calls.at(-1).name,'clock_adjust');assert.equal(calls.at(-1).args.p_user,users[0].id);
 await admin.getByRole('button',{name:'Coordenador',exact:true}).click();
 await admin.getByLabel('Mês',{exact:true}).fill('2026-01');
 const driver=await pageFor(users[2],true);
 await driver.locator('summary').filter({hasText:'Ajustar horário / ponto esquecido'}).click();
 await driver.getByLabel('Data da marcação').fill('2026-01-05');
 await driver.getByLabel('Marcação que deseja corrigir').selectOption(entries[2].id);
 await driver.getByLabel('Novo horário solicitado').fill('08:10');
 await driver.getByLabel('Justificativa obrigatória').fill('Conferir horário do motorista.');
 await driver.getByRole('button',{name:'Enviar solicitação'}).click();
 await driver.getByText('Pedido enviado para aprovação do coordenador.').waitFor();
 await driver.screenshot({path:'driver-change.png',fullPage:true});
 assert.equal(await driver.getByRole('button',{name:/Imprimir|Espelho mensal/}).count(),0);
 assert.equal(await driver.getByRole('button',{name:'Exportar Excel',exact:true}).count(),temporaryExport ? 1 : 0);
 if (temporaryExport) {
   const downloaded=driver.waitForEvent('download');
   await driver.getByRole('button',{name:'Exportar Excel',exact:true}).click();
   assert.match((await downloaded).suggestedFilename(), /Motorista-Teste/);
 }
 assert.equal(await driver.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);
 await admin.getByRole('button',{name:'Pedidos de ponto',exact:true}).click();
 const darticle=admin.locator('article').filter({hasText:'Conferir horário do motorista.'});
 await darticle.getByRole('button',{name:'Recusar alteração'}).click();
 await admin.getByLabel('Parecer (opcional)').fill('Horário original conferido e mantido.');
 await admin.getByRole('button',{name:'Confirmar decisão'}).click();
 await admin.getByText('Pedido recusado. O ponto não foi alterado.').waitFor();
 assert.equal(entries[2].timestamp,'2026-01-05T11:00:00Z');
 await admin.getByRole('button',{name:'Calendário e abonos',exact:true}).click();
 await admin.getByLabel('Mês',{exact:true}).fill('2026-09');
 await admin.getByLabel('Data inicial',{exact:true}).fill('2026-09-07');
 await admin.getByLabel('Data final',{exact:true}).fill('2026-09-07');
 await admin.getByLabel('Nome (opcional)',{exact:true}).fill('Dispensa de teste');
 await admin.getByRole('button',{name:'Salvar calendário',exact:true}).click();
 await admin.getByText('Calendário atualizado. Os saldos e relatórios já consideram a alteração.',{exact:true}).waitFor();
 assert.equal(calendar[0].kind,'off');assert.equal(calendar[0].user_id,null);
 await emp.getByRole('button',{name:'Minhas marcações',exact:true}).click();
 await emp.getByLabel('Mês',{exact:true}).fill('2026-09');
 await emp.locator('strong').filter({hasText:'Dispensa de teste'}).waitFor();
 assert.equal(await emp.getByRole('columnheader',{name:'Saldo',exact:true}).count(),0);
 admin.once('dialog',d=>d.accept());
 await admin.getByRole('button',{name:'Cancelar lançamento',exact:true}).click();
 await admin.getByText('Lançamento cancelado.',{exact:true}).waitFor();
 assert.ok(calendar[0].cancelled_at);
 assert.deepEqual(errors,[]);
 console.log('PASS: correção/reenvio, ponto esquecido, aprovação sem parecer, ajuste próprio direto, histórico oculto, espelho e motorista em celular.');
}finally{await browser?.close();server.kill();}
