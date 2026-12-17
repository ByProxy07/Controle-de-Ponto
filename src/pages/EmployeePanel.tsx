import WorkCalendar from "@/components/WorkCalendar";
import { LiveClock } from "@/components/LiveClock";
import type { CalendarRule } from "@/lib/workCalendar";
import { createRequestId } from "@/lib/requestId";
import PunchChangeRequests from "@/components/PunchChangeRequests";
import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui";
import TimeSheet from "@/components/TimeSheet";
import Occurrences from "@/components/Occurrences";
import { readRows, rpc, errorMessage } from "@/lib/supabaseClient";
import {
  dayKey,
  formatDate,
  formatTime,
  formatDuration,
  getTodayEntries,
  getNextPunchType,
  calculateWorkedMinutes,
  getDeviceInfo,
} from "@/lib/timeUtils";
import { PUNCH_TYPES, type TimeEntry, type Occurrence } from "@/lib/types";
import { getCurrentPosition } from "@/lib/geolocation";
import { exportReport } from "@/lib/excelExport";
import { employeeExportEnabled } from "@/lib/features";

export default function EmployeePanel() {
  const { profile, signOut } = useAuth();
  const [tab, setTab] = useState("punch");
  const [month, setMonth] = useState(dayKey().slice(0, 7));
  const [calendar, setCalendar] = useState<CalendarRule[]>([]);
  const [entries, setEntries] = useState<TimeEntry[]>([]);
  const [today, setToday] = useState<TimeEntry[]>([]);
  const [occurrences, setOccurrences] = useState<Occurrence[]>([]);
  const [now, setNow] = useState(new Date());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [online, setOnline] = useState(navigator.onLine);
  const [receipt, setReceipt] = useState<TimeEntry | null>(null);
  const generation = useRef(0);
  const punching = useRef(false);
  const currentMonth = dayKey(now).slice(0, 7);

  const load = useCallback(async () => {
    if (!profile) return;
    const version = ++generation.current;
    setLoading(true);
    setError("");
    try {
      const [rows, current, occ, c] = await Promise.all([
        readRows<TimeEntry>("time_entries", { user: profile.id, month }),
        month === currentMonth
          ? Promise.resolve(null)
          : readRows<TimeEntry>("time_entries", {
              user: profile.id,
              month: currentMonth,
            }),
        readRows<Occurrence>("occurrences", { user: profile.id }),
        readRows<CalendarRule>("work_calendar"),
      ]);
      if (version === generation.current) {
        setEntries(rows);
        setToday(current ?? rows);
        setOccurrences(occ);
        setCalendar(c);
      }
    } catch (e) {
      if (version === generation.current) setError(errorMessage(e));
    } finally {
      if (version === generation.current) setLoading(false);
    }
  }, [profile, month, currentMonth]);

  useEffect(() => {
    const counter = generation;
    void load();
    return () => {
      counter.current++;
    };
  }, [load]);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    const refresh = () => {
      setOnline(navigator.onLine);
      if (navigator.onLine) void load();
    };
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [load]);

  if (!profile) return null;
  const next = getNextPunchType(today);
  const todayRows = getTodayEntries(today, now);

  async function punch() {
    if (!profile || !next || punching.current) return;
    punching.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      // Captura a localização de forma segura; se falhar ou estiver em HTTP, não trava a execução
      let geo = { latitude: null as number | null, longitude: null as number | null };
      try {
        geo = await getCurrentPosition();
      } catch (e) {
        console.warn("Não foi possível obter a localização:", e);
      }

      const storageKey = `clock-request:${profile.id}:${dayKey()}:${next}`;
      const requestId = localStorage.getItem(storageKey) || createRequestId();
      localStorage.setItem(storageKey, requestId);

      const record = await rpc<TimeEntry>("clock_punch", {
        p_request_id: requestId,
        p_type: next,
        p_lat: geo.latitude,
        p_lng: geo.longitude,
        p_device: getDeviceInfo(),
      });

      localStorage.removeItem(storageKey);
      setReceipt(record);
      setNotice(`Ponto confirmado às ${formatTime(record.timestamp)}.`);
      // Aplicação imediata evita segundo clique antes de a releitura terminar.
      setToday((rows) => [...rows.filter((e) => e.id !== record.id), record]);
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      punching.current = false;
      setBusy(false);
    }
  }

  async function exportData() {
    if (!profile?.active || (profile.role !== "admin" && !employeeExportEnabled)) return;
    setBusy(true);
    try {
      await exportReport([profile], entries, month, occurrences, calendar);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="max-w-6xl mx-auto p-4 sm:p-8 space-y-6">
      <header className="workspace-header flex justify-between items-start gap-4">
        <div>
          <p className="text-emerald-700 font-medium">Meu ponto</p>
          <h1 className="text-2xl font-bold">{profile.name}</h1>
          <p className="text-sm text-slate-500">
            {profile.job_title || "Colaborador"} · Horário de Brasília
          </p>
        </div>
        <Button variant="outline" onClick={signOut}>
          Sair
        </Button>
      </header>
      <LiveClock />
      {!online && (
        <p className="error" role="alert">
          Sem conexão. Nenhum ponto será confirmado até o servidor responder.
          Não há registro offline.
        </p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
      <nav aria-label="Meu ponto" className="workspace-nav flex flex-wrap gap-2">
        {[
          ["punch", "Registrar ponto"],
          ["sheet", profile.role === "admin" ? "Espelho mensal" : "Minhas marcações"],
          ["changes", profile.role === "admin" ? "Ajustar meu ponto" : "Ajustar / ponto esquecido"],
          ["occ", "Solicitações"],
        ].map(([key, label]) => (
          <Button
            key={key}
            variant={tab === key ? "primary" : "secondary"}
            aria-current={tab === key ? "page" : undefined}
            onClick={() => setTab(key)}
          >
            {label}
          </Button>
        ))}
        <Button variant="outline" disabled={loading} onClick={load}>
          <RefreshCw size={16} />
          Atualizar
        </Button>
      </nav>
      {loading && <p role="status">Atualizando registros…</p>}
      {tab === "punch" && (
        <>
          <section className="panel text-center py-8">
            <p className="text-xs font-semibold uppercase tracking-widest text-emerald-700">Jornada de hoje</p>
            <p className="text-3xl font-bold my-3">{next ? "Registre sua próxima marcação" : "Jornada registrada"}</p>
            <progress className="journey-progress mb-3" max={4} value={new Set(todayRows.map(entry => entry.type)).size} aria-label="Marcações registradas hoje" />
            <p className="text-sm text-slate-500 mb-3">{new Set(todayRows.map(entry => entry.type)).size} de 4 marcações registradas</p>
            <p className="text-slate-500 mb-5">
              Progresso estimado de hoje:{" "}
              {formatDuration(calculateWorkedMinutes(todayRows, true, now))}
            </p>
            <Button
              size="lg"
              disabled={!next || busy || loading || !online || !!error}
              onClick={punch}
            >
              {busy
                ? "Confirmando…"
                : next
                  ? PUNCH_TYPES.find((t) => t.type === next)?.label
                  : "Jornada registrada"}
            </Button>
            <p className="mt-4 text-xs text-slate-500">
              Horário definitivo fornecido pelo servidor. A localização é
              capturada a cada registro.
            </p>
          </section>
          <section className="grid sm:grid-cols-4 gap-3">
            {PUNCH_TYPES.map((t) => (
              <div className="panel" key={t.type}>
                <p className="text-sm text-slate-500">{t.label}</p>
                <strong className="text-2xl">
                  {todayRows.find((e) => e.type === t.type)
                    ? formatTime(
                        todayRows.find((e) => e.type === t.type)!.timestamp,
                      )
                    : "—"}
                </strong>
              </div>
            ))}
          </section>
          {receipt && (
            <section className="panel">
              <h2 className="font-bold">Confirmação do registro</h2>
              <p>
                {profile.name} · {formatDate(receipt.timestamp)} às{" "}
                {formatTime(receipt.timestamp)}
              </p>
              <p className="text-xs break-all">Protocolo: {receipt.id}</p>
              <p className="text-xs text-slate-500">
                Confirmação interna; não substitui comprovante regulamentar.
              </p>
              {profile.role === "admin" && <Button variant="outline" onClick={() => window.print()}>
                Imprimir confirmação
              </Button>}
            </section>
          )}
        </>
      )}
      {tab === "sheet" && (
        <section className="panel space-y-4">
          <div className="flex flex-wrap gap-3 no-print">
            <label className="field">
              Mês
              <input
                type="month"
                required
                value={month}
                onChange={(e) => {
                  if (e.target.value) setMonth(e.target.value);
                }}
              />
            </label>
            {(profile.role === "admin" || employeeExportEnabled) &&
            <Button disabled={busy || loading || !!error} onClick={exportData}>
              {busy ? "Preparando planilha…" : "Exportar Excel"}
            </Button>}
            {profile.role === "admin" &&
            <Button
              variant="outline"
              disabled={loading || !!error}
              onClick={() => window.print()}
            >
              Imprimir / PDF
            </Button>}
          </div>
          {employeeExportEnabled && profile.role !== "admin" && <p className="notice">Download temporariamente liberado. Você pode editar o arquivo no Excel. Para alterar os pontos no sistema, envie um pedido em “Ajustar / ponto esquecido”; o arquivo editado não é importado automaticamente.</p>}
          {!loading && !error && (
            <>
            <WorkCalendar rules={calendar} month={month} onRefresh={load} />
            {profile.role === "admin" ? (
              <TimeSheet entries={entries} month={month} profile={profile} calendar={calendar} />
            ) : (
              <>
                <h2 className="font-bold">Minhas marcações</h2>
                <p className="text-sm text-slate-500">Confira seus registros. Para corrigir um horário ou incluir um ponto esquecido, use “Ajustar / ponto esquecido”. A alteração depende da aprovação do coordenador.</p>
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead><tr>{["Data", "Marcação", "Horário", "Situação"].map(label => <th key={label}>{label}</th>)}</tr></thead>
                    <tbody>
                      {entries.filter(entry => entry.user_id === profile.id && !entry.voided_at && dayKey(entry.timestamp).startsWith(`${month}-`)).sort((a, b) => b.timestamp.localeCompare(a.timestamp)).map(entry => (
                        <tr key={entry.id}>
                          <td>{formatDate(entry.timestamp)}</td>
                          <td>{PUNCH_TYPES.find(type => type.type === entry.type)?.label}</td>
                          <td>{formatTime(entry.timestamp)}</td>
                          <td>{entry.edited_at ? "Ajustado pelo coordenador" : "Registrado"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!entries.some(entry => entry.user_id === profile.id && !entry.voided_at && dayKey(entry.timestamp).startsWith(`${month}-`)) && <p>Nenhuma marcação neste mês.</p>}
              </>
            )}
            </>
          )}
        </section>
      )}
      {tab === "changes" && <PunchChangeRequests profile={profile} onRefresh={load} />}
      {tab === "occ" && (
        <Occurrences items={occurrences} profile={profile} onRefresh={load} />
      )}
    </main>
  );
}
