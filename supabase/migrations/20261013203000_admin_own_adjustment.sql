-- Permite ao admin ativo ajustar diretamente a própria jornada, com auditoria.
-- Executar após a migração de pedidos de alteração de 07/10/2026.
BEGIN;
CREATE OR REPLACE FUNCTION public.clock_adjust(p_user uuid, p_entry uuid, p_timestamp timestamptz, p_type text, p_reason text, p_void boolean DEFAULT false)
RETURNS public.time_entries LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE old_r public.time_entries; r public.time_entries; target_day date; type_order int; BEGIN
 IF NOT public.is_admin() THEN RAISE EXCEPTION 'Acesso restrito ao administrador.'; END IF;
 p_reason := coalesce(trim(p_reason), '');
 IF length(p_reason) > 1000 THEN RAISE EXCEPTION 'A justificativa deve ter no máximo 1000 caracteres.'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_user::text,0));
 IF p_entry IS NOT NULL THEN
 SELECT * INTO old_r FROM public.time_entries WHERE id=p_entry AND user_id=p_user FOR UPDATE;
 IF NOT FOUND OR old_r.voided_at IS NOT NULL THEN RAISE EXCEPTION 'Registro inexistente ou já cancelado.'; END IF;
 END IF;
 IF p_void THEN
 IF p_entry IS NULL THEN RAISE EXCEPTION 'Selecione o registro.'; END IF;
 UPDATE public.time_entries SET voided_at=now(),edited_at=now(),edited_by=auth.uid(),edit_reason=trim(p_reason) WHERE id=p_entry RETURNING * INTO r;
 ELSE
 type_order := array_position(ARRAY['entry_1','exit_1','entry_2','exit_2'],p_type);
 IF type_order IS NULL OR p_timestamp IS NULL OR p_timestamp > now() THEN RAISE EXCEPTION 'Tipo ou horário inválido; não use datas futuras.'; END IF;
 target_day := (p_timestamp AT TIME ZONE 'America/Sao_Paulo')::date;
 IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=p_user AND active AND attendance_start <= target_day) THEN RAISE EXCEPTION 'Colaborador inativo ou data anterior ao início do controle.'; END IF;
 IF EXISTS(SELECT 1 FROM public.time_entries e WHERE e.user_id=p_user AND e.voided_at IS NULL AND e.id IS DISTINCT FROM p_entry
 AND (e.timestamp AT TIME ZONE 'America/Sao_Paulo')::date=target_day
 AND ((array_position(ARRAY['entry_1','exit_1','entry_2','exit_2'],e.type) < type_order AND e.timestamp >= p_timestamp)
 OR (array_position(ARRAY['entry_1','exit_1','entry_2','exit_2'],e.type) > type_order AND e.timestamp <= p_timestamp))) THEN RAISE EXCEPTION 'Horário fora da ordem das marcações.'; END IF;
 IF p_entry IS NULL THEN
 INSERT INTO public.time_entries(user_id,timestamp,type,edit_reason,edited_by,edited_at) VALUES(p_user,p_timestamp,p_type,trim(p_reason),auth.uid(),now()) RETURNING * INTO r;
 ELSE
 UPDATE public.time_entries SET timestamp=p_timestamp,type=p_type,edit_reason=trim(p_reason),edited_by=auth.uid(),edited_at=now() WHERE id=p_entry RETURNING * INTO r;
 END IF;
 END IF;
 INSERT INTO public.audit_events(actor_id,entity,entity_id,subject_id,action,reason,before_data,after_data)
 VALUES(auth.uid(),'time_entries',r.id,p_user,CASE WHEN p_void THEN 'void' WHEN p_entry IS NULL THEN 'add' ELSE 'adjust' END,trim(p_reason),CASE WHEN p_entry IS NULL THEN NULL ELSE to_jsonb(old_r) END,to_jsonb(r));
 RETURN r;
END $$;



REVOKE ALL ON FUNCTION public.clock_adjust(uuid,uuid,timestamptz,text,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.clock_adjust(uuid,uuid,timestamptz,text,text,boolean) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
