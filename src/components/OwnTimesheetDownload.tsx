import { useState } from "react";
import { Button } from "./ui";
import { dayKey } from "@/lib/timeUtils";
import { employeeExportEnabled } from "@/lib/features";
import { errorMessage, readRows } from "@/lib/supabaseClient";
import { exportReport } from "@/lib/excelExport";
import type { Profile, TimeEntry, Occurrence } from "@/lib/types";
import type { CalendarRule } from "@/lib/workCalendar";

export function OwnTimesheetDownload({ profile }: {profile: Profile}) {
  const [month, setMonth] = useState(dayKey().slice(0, 7));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!employeeExportEnabled || !profile.active) return null;
  async function download() {
    setBusy(true); setError("");
    try {
      const [entries, occurrences, calendar] = await Promise.all([
        readRows<TimeEntry>("time_entries", {user: profile.id, month}),
        readRows<Occurrence>("occurrences", {user: profile.id}),
        readRows<CalendarRule>("work_calendar"),
      ]);
      await exportReport([profile], entries, month, occurrences, calendar);
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  return <section className="panel my-5 space-y-3 text-base" aria-label="Minha planilha">
    <h3 className="font-bold">Minha planilha</h3>
    <p>Download temporariamente liberado. Editar o arquivo no Excel não altera os pontos no sistema. Para corrigir registros, envie um pedido de ajuste.</p>
    <label className="field">Mês da planilha<input type="month" value={month} disabled={busy} onChange={e => {if(e.target.value) setMonth(e.target.value);}} /></label>
    {error && <p className="error" role="alert">{error}</p>}
    <Button disabled={busy} onClick={download}>{busy ? "Preparando planilha…" : "Exportar Excel"}</Button>
  </section>;
}
