export interface CalendarRule {
  id: string; user_id: string | null; start_date: string; end_date: string;
  kind: 'holiday' | 'off' | 'credit' | 'compensation' | 'notice';
  title: string; minutes: number; source: string; cancelled_at: string | null;
}
export const calendarLabels = { holiday: 'Feriado', off: 'Dispensa / abono integral', credit: 'Abono parcial', compensation: 'Sem expediente a compensar', notice: 'Informativo (sem abono)' };
export function calendarForDay(rules: CalendarRule[], date: string, userId?: string) {
  return rules.filter(r => !r.cancelled_at && r.start_date <= date && r.end_date >= date && (!r.user_id || r.user_id === userId));
}
