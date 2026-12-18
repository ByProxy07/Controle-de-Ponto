import { useEffect, useState, type ReactNode } from "react";
import { Clock3, Wifi, WifiOff, CalendarDays } from "lucide-react";
import { formatDateLong, TIME_ZONE } from "@/lib/timeUtils";

export function LiveClock({ children }: { children?: ReactNode }) {
  const [now, setNow] = useState(() => new Date());
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const tick = () => setNow(new Date());
    const connection = () => setOnline(navigator.onLine);
    const timer = window.setInterval(tick, 1000);
    window.addEventListener("online", connection);
    window.addEventListener("offline", connection);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", connection);
      window.removeEventListener("offline", connection);
      window.removeEventListener("focus", tick);
    };
  }, []);
  const time = now.toLocaleTimeString("pt-BR", {timeZone: TIME_ZONE, hour:"2-digit", minute:"2-digit", second:"2-digit"});
  return (
    <section className="live-clock no-print" aria-label={children ? "Registro de ponto" : "Relógio e jornada"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest"><Clock3 size={16} aria-hidden="true" /> Horário de Brasília</p>
        <span className="clock-connection inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium">
          {online ? <Wifi size={14} aria-hidden="true" /> : <WifiOff size={14} aria-hidden="true" />}
          {online ? "Rede conectada" : "Sem conexão"}
        </span>
      </div>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-5">
        <div>
          <time className="block font-mono text-4xl sm:text-5xl font-semibold tabular-nums tracking-wider" dateTime={now.toISOString()} role="timer" aria-live="off">{time}</time>
          <p className="mt-2 text-sm capitalize">{formatDateLong(now)}</p>
        </div>
        <div className="clock-schedule flex items-center gap-3 rounded-xl px-4 py-3">
          <CalendarDays size={24} aria-hidden="true" />
          <div><p className="text-xl font-bold">42h <span className="text-sm font-normal">/ semana</span></p><p className="text-xs mt-1">Seg–sex · 8h24 por dia</p></div>
        </div>
      </div>
      {children && <div className="mt-6 border-t border-slate-600/60 pt-5">{children}</div>}
      <p className="mt-4 text-xs opacity-80">Relógio do dispositivo. O ponto é confirmado com o horário do servidor.</p>
    </section>
  );
}
