import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
const source = readFileSync(
  new URL("../src/lib/timeUtils.ts", import.meta.url),
  "utf8",
);
const calendarJs = ts.transpileModule(readFileSync(new URL("../src/lib/workCalendar.ts", import.meta.url),"utf8"), {compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText;
const calendarUrl = "data:text/javascript;base64," + Buffer.from(calendarJs).toString("base64");
const js = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2020,
  },
}).outputText.replace("./workCalendar", calendarUrl);
const u = await import(
  "data:text/javascript;base64," + Buffer.from(js).toString("base64")
);
const day = "2026-09-10";
const entries = ["08:00", "12:00", "13:00", "17:48"].map((time, i) => ({
  id: String(i),
  user_id: "user",
  type: u.ORDER[i],
  timestamp: `${day}T${time}:00-03:00`,
}));
const profile = {
  attendance_start: "2026-09-01",
  work_schedule: { daily_target_minutes: 528, work_days: [1, 2, 3, 4, 5] },
};
test("historical day = 528 minutes, independent of today", () =>
  assert.equal(u.calculateWorkedMinutes(entries), 528));
test("completed historical summary has zero balance", () => {
  const d = u
    .summarizeMonth(
      entries,
      "2026-09",
      profile,
      new Date("2026-09-21T12:00:00Z"),
    )
    .find((d) => d.date === day);
  assert.equal(d.balanceMinutes, 0);
  assert.equal(d.status, "complete");
});
test("open historical interval never runs until now", () =>
  assert.equal(
    u.calculateWorkedMinutes(entries.slice(0, 1), true, new Date("2026-09-21")),
    0,
  ));
test("first ongoing interval counts without requiring a second punch", () =>
  assert.equal(
    u.calculateWorkedMinutes(
      entries.slice(0, 1),
      true,
      new Date("2026-09-10T10:00:00-03:00"),
    ),
    120,
  ));
test("future weekdays do not create debt", () =>
  assert.equal(
    u
      .summarizeMonth([], "2026-10", profile, new Date("2026-09-21"))
      .reduce((a, d) => a + d.balanceMinutes, 0),
    0,
  ));
test("before attendance start does not create debt", () =>
  assert.equal(
    u
      .summarizeMonth([], "2026-08", profile, new Date("2026-09-21"))
      .reduce((a, d) => a + d.balanceMinutes, 0),
    0,
  ));
test("cancelled punches do not count", () =>
  assert.equal(
    u.calculateWorkedMinutes(
      entries.map((e) => ({ ...e, voided_at: "2026-09-11" })),
    ),
    0,
  ));
test("timezone groups UTC early hours into prior Brazil date", () =>
  assert.equal(u.dayKey("2026-09-11T01:00:00Z"), "2026-09-10"));
test("date-only strings display without shifting day", () =>
  assert.equal(u.formatDate("2026-09-10"), "10/09/2026"));
test("month bounds December rolls into January", () =>
  assert.deepEqual(u.monthBounds("2026-12"), {
    start: "2026-12-01T00:00:00-03:00",
    end: "2027-01-01T00:00:00-03:00",
  }));
test("partial historical day flagged rather than final deficit", () => {
  const d = u
    .summarizeMonth(
      entries.slice(0, 3),
      "2026-09",
      profile,
      new Date("2026-09-21"),
    )
    .find((d) => d.date === day);
  assert.equal(d.status, "partial");
  assert.equal(d.balanceMinutes, 0);
  assert.equal(d.workedMinutes, 240);
});
test("weekend complete day counts as surplus", () => {
  const sat = entries.map((e) => ({
    ...e,
    timestamp: e.timestamp.replace(day, "2026-09-12"),
  }));
  const d = u
    .summarizeMonth(sat, "2026-09", profile, new Date("2026-09-21"))
    .find((d) => d.date === "2026-09-12");
  assert.equal(d.balanceMinutes, 528);
});
test("invalid negative interval cannot subtract time", () =>
  assert.equal(
    u.calculateWorkedMinutes([
      { ...entries[0], timestamp: entries[1].timestamp },
      { ...entries[1], timestamp: entries[0].timestamp },
    ]),
    0,
  ));

const rule=(changes={})=>({id:'r',user_id:null,start_date:'2026-09-10',end_date:'2026-09-10',kind:'holiday',title:'Feriado',minutes:0,source:'',cancelled_at:null,...changes});
const summary=(list,cal,p={...profile,id:'user'},month='2026-09',now=new Date('2026-10-01T15:00Z'))=>u.summarizeMonth(list,month,p,now,cal);
test('feriado sem marcação não gera déficit; trabalho real permanece',()=>{
 const r=summary([], [rule()]).find(d=>d.date===day);assert.equal(r.expectedMinutes,0);assert.equal(r.balanceMinutes,0);
 assert.equal(summary(entries,[rule()]).find(d=>d.date===day).workedMinutes,528);
});
test('abono parcial é limitado à falta e sobreposição não soma créditos',()=>{
 const r=summary([], [rule({kind:'credit',minutes:120}),rule({kind:'credit',minutes:180})]).find(d=>d.date===day);
 assert.equal(r.creditedMinutes,180);assert.equal(r.balanceMinutes,-348);
 assert.equal(summary(entries,[rule({kind:'credit',minutes:120})]).find(d=>d.date===day).creditedMinutes,0);
 assert.equal(summary([], [rule(),rule({kind:'credit',minutes:120})]).find(d=>d.date===day).creditedMinutes,0);
});
test('dispensa por intervalo atravessa mês e ano; individual não afeta outro usuário',()=>{
 const r=rule({kind:'off',user_id:'user',start_date:'2026-12-28',end_date:'2027-01-03'});
 assert.equal(summary([], [r],{...profile,id:'user'},'2027-01',new Date('2027-02-01T15:00Z'))[0].expectedMinutes,0);
 assert.equal(summary([], [r],{...profile,id:'other'},'2027-01',new Date('2027-02-01T15:00Z'))[0].expectedMinutes,504);
});
test('cancelamento restaura previsão; informação e compensação não abonam',()=>{
 for(const r of [rule({cancelled_at:'2026-09-11'}),rule({kind:'notice'}),rule({kind:'compensation'})]) assert.equal(summary([], [r]).find(d=>d.date===day).balanceMinutes,-528);
});
test('abono não gera crédito no futuro, fim de semana ou antes da admissão',()=>{
 const r=rule({kind:'credit',minutes:528,start_date:'2026-09-01',end_date:'2026-09-30'});
 assert.equal(summary([], [r],{...profile,id:'user'},'2026-09',new Date('2026-09-01T15:00Z'))[9].creditedMinutes,0);
 assert.equal(summary([], [r]).find(d=>d.date==='2026-09-12').creditedMinutes,0);
 assert.equal(summary([], [r],{...profile,id:'user',attendance_start:'2026-09-20'})[9].creditedMinutes,0);
});

test('SETRE: almoço 1h30 seg/sex e 1h ter/qua/qui resulta em 44 horas; motorista mantém escala',()=>{
 const p={...profile,id:'user',account_kind:'team'};
 const days=summary([],[],p).filter(d=>d.date>='2026-09-07' && d.date<='2026-09-11');
 assert.deepEqual(days.map(d=>d.expectedMinutes),[510,540,540,540,510]);
 assert.equal(days.reduce((n,d)=>n+d.expectedMinutes,0),2640);
 assert.equal(summary([],[],{...p,account_kind:'driver'}).find(d=>d.date===day).expectedMinutes,528);
 const actual=['08:00','12:00','13:30','18:00'].map((t,i)=>({id:String(i),user_id:'user',type:u.ORDER[i],timestamp:`2026-09-07T${t}:00-03:00`}));
 assert.equal(summary(actual,[],p).find(d=>d.date==='2026-09-07').balanceMinutes,0);
 assert.equal(summary([], [rule()],p).find(d=>d.date===day).expectedMinutes,0);
});

test('42h para equipe e motoristas desde 16/12; dias anteriores mantêm regra histórica',()=>{
 for(const account_kind of ['team','driver']) {
  const p={...profile,id:'user',account_kind};
  assert.equal(u.scheduledMinutes('2026-11-30',p),account_kind==='team'?510:528);
  assert.equal(u.scheduledMinutes('2026-12-15',p),account_kind==='team'?540:528);
  assert.equal(u.scheduledMinutes('2026-12-16',p),504);
  const days=summary([],[],p,'2026-12',new Date('2027-01-01T15:00Z'));
  assert.equal(days[14].expectedMinutes,account_kind==='team'?540:528);
  assert.equal(days[15].expectedMinutes,504);
  const week=days.filter(d=>d.date>='2026-12-21'&&d.date<='2026-12-27');
  assert.deepEqual(week.map(d=>d.expectedMinutes),[504,504,504,504,504,0,0]);
  assert.equal(week.reduce((n,d)=>n+d.expectedMinutes,0),2520);
  const actual=['08:00','12:00','13:00','17:24'].map((time,i)=>({id:String(i),user_id:'user',type:u.ORDER[i],timestamp:`2026-12-16T${time}:00-03:00`}));
  const d=summary(actual,[],p,'2026-12',new Date('2027-01-01T15:00Z'))[15];
  assert.equal(d.workedMinutes,504);assert.equal(d.balanceMinutes,0);
 }
});
test('nova regra vale também para escalas personalizadas; feriados e futuro continuam sem déficit',()=>{
 const p={...profile,id:'user',work_schedule:{daily_target_minutes:360,work_days:[0,1,2,3,4,5,6],daily_target_by_weekday:{'2':600}}};
 assert.equal(u.scheduledMinutes('2026-11-24',p),600);
 assert.equal(u.scheduledMinutes('2026-12-15',p),600);
 assert.equal(u.scheduledMinutes('2026-12-16',p),504);
 assert.equal(u.scheduledMinutes('2026-12-20',p),0);
 const holiday=rule({start_date:'2026-12-16',end_date:'2026-12-16'});
 assert.equal(summary([], [holiday],p,'2026-12',new Date('2027-01-01T15:00Z'))[15].expectedMinutes,0);
 assert.equal(summary([], [],p,'2026-12',new Date('2026-12-16T15:00Z'))[16].expectedMinutes,0);
});
