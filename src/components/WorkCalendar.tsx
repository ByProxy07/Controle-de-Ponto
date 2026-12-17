import { useRef, useState } from 'react';
import { Button } from './ui';
import { rpc, errorMessage } from '@/lib/supabaseClient';
import { createRequestId } from '@/lib/requestId';
import { dayKey, formatDate, formatDuration } from '@/lib/timeUtils';
import { calendarLabels, type CalendarRule } from '@/lib/workCalendar';
import type { Profile } from '@/lib/types';
export default function WorkCalendar({rules, profiles = [], month, admin = false, onRefresh}: {
  rules: CalendarRule[]; profiles?: Profile[]; month: string; admin?: boolean; onRefresh: () => Promise<void>;
}) {
  const [start, setStart] = useState(dayKey()), [end, setEnd] = useState(dayKey());
  const [kind, setKind] = useState<CalendarRule['kind']>('off');
  const [user, setUser] = useState(''), [title, setTitle] = useState('');
  const [hours, setHours] = useState('01:00'), [source, setSource] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const attempt = useRef<{key: string; id: string} | null>(null);
  const lock = useRef(false);
  const visible = rules.filter(r => !r.cancelled_at && r.start_date.slice(0,7) <= month && r.end_date.slice(0,7) >= month).sort((a,b)=>a.start_date.localeCompare(b.start_date));
  async function save(e: React.FormEvent) {
    e.preventDefault(); if(lock.current) return; lock.current=true;setBusy(true);setError('');setNotice('');
    try {
      const [h,m] = hours.split(':').map(Number);
      const args = {p_user:user || null,p_start:start,p_end:end,p_kind:kind,p_title:title.trim() || calendarLabels[kind],p_minutes:kind==='credit' ? h*60+m : 0,p_source:source.trim()};
      const key=JSON.stringify(args); if(attempt.current?.key!==key) attempt.current={key,id:createRequestId()};
      await rpc('clock_calendar_save',{p_id:attempt.current.id,...args});attempt.current=null;
      await onRefresh();setNotice('Calendário atualizado. Os saldos e relatórios já consideram a alteração.');
    } catch(e){setError(errorMessage(e));}finally{lock.current=false;setBusy(false);}
  }
  async function cancel(r:CalendarRule) {
    if(lock.current || !window.confirm(`Cancelar “${r.title}”? Os saldos serão recalculados.`))return;
    lock.current=true;setBusy(true);setError('');
    try{await rpc('clock_calendar_cancel',{p_id:r.id});await onRefresh();setNotice('Lançamento cancelado.');}
    catch(e){setError(errorMessage(e));}finally{lock.current=false;setBusy(false);}
  }
  return <section className="panel space-y-4">
    <h2 className="text-xl font-bold">Calendário SETRE · Salvador</h2>
    <p>Feriados e dispensas não geram horas negativas. Abonos não criam marcações de ponto.</p>
    {admin && <p className="text-sm">Os feriados cadastrados abrangem 2026. Dia do Servidor, Carnaval, pontos facultativos e recessos dependem da orientação do órgão. Cadastre o período autorizado; a semana de fim de ano não é presumida.</p>}
    {error && <p className="error" role="alert">{error}</p>}{notice && <p className="notice" role="status">{notice}</p>}
    {admin && <form onSubmit={save} className="space-y-3 border rounded-xl p-4">
      <h3 className="font-bold">Adicionar feriado, recesso ou abono</h3>
      <fieldset disabled={busy} className="grid sm:grid-cols-2 gap-3">
        <label className="field">Aplicar a<select value={user} onChange={e=>setUser(e.target.value)}><option value="">Todos — equipe e motoristas</option>{profiles.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label className="field">Tratamento<select value={kind} onChange={e=>setKind(e.target.value as CalendarRule['kind'])}>{Object.entries(calendarLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
        <label className="field">Data inicial<input type="date" required value={start} onChange={e=>{setStart(e.target.value);if(end<e.target.value)setEnd(e.target.value);}} /></label>
        <label className="field">Data final<input type="date" required min={start} value={end} onChange={e=>setEnd(e.target.value)} /></label>
        {kind==='credit' && <label className="field">Horas abonadas por dia<input type="time" required value={hours} onChange={e=>setHours(e.target.value)} /></label>}
        <label className="field">Nome (opcional)<input maxLength={160} placeholder="Ex.: Recesso autorizado" value={title} onChange={e=>setTitle(e.target.value)} /></label>
        <label className="field">Observação / portaria (opcional)<input maxLength={1000} value={source} onChange={e=>setSource(e.target.value)} /></label>
      </fieldset>
      {kind==='compensation' && <p>Esta opção mantém a carga prevista e identifica as horas a compensar. Não é abono. A distribuição da reposição segue a orientação da chefia; este sistema não transfere automaticamente saldo entre meses.</p>}
      {kind==='credit' && <p>O abono cobre somente as horas que faltam na jornada. Em lançamentos sobrepostos vale o maior abono diário, sem somar duplicações.</p>}
      <Button disabled={busy}>Salvar calendário</Button>
    </form>}
    {!visible.length && <p>Nenhum lançamento neste mês.</p>}
    {visible.map(r=><article key={r.id} className="border rounded-lg p-3 space-y-1">
      <strong>{formatDate(r.start_date)}{r.end_date!==r.start_date && ` a ${formatDate(r.end_date)}`} · {r.title}</strong>
      <p>{calendarLabels[r.kind]}{r.kind==='credit' && ` · ${formatDuration(r.minutes)} por dia`}{admin && ` · ${r.user_id ? profiles.find(p=>p.id===r.user_id)?.name ?? 'Colaborador' : 'Todos'}`}</p>
      {r.source && <p className="text-sm break-words">{r.source}</p>}
      {admin && <Button variant="outline" size="sm" disabled={busy} onClick={()=>cancel(r)}>Cancelar lançamento</Button>}
    </article>)}
  </section>;
}
