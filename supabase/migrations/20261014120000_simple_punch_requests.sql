-- Atualização de 14/10/2026: fluxo simples e solicitação de marcação esquecida.
-- Aplicar no Supabase atual após a migração de pedidos de 07/10. Não apaga dados.
BEGIN;
ALTER TABLE public.punch_change_requests ADD COLUMN IF NOT EXISTS request_kind text NOT NULL DEFAULT 'change' CHECK(request_kind IN ('change','missing'));
ALTER TABLE public.punch_change_requests ADD COLUMN IF NOT EXISTS requested_type text CHECK(requested_type IN ('entry_1','exit_1','entry_2','exit_2'));
ALTER TABLE public.punch_change_requests ALTER COLUMN entry_id DROP NOT NULL;
ALTER TABLE public.punch_change_requests ALTER COLUMN original_timestamp DROP NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS punch_missing_pending_day_type ON public.punch_change_requests
(user_id,((requested_timestamp AT TIME ZONE 'America/Sao_Paulo')::date),requested_type)
WHERE status='pending' AND request_kind='missing';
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
 IF type_order IS NULL OR p_timestamp IS NULL OR NOT isfinite(p_timestamp) OR p_timestamp > now() THEN RAISE EXCEPTION 'Tipo ou horário inválido; não use datas futuras.'; END IF;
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




CREATE OR REPLACE FUNCTION public.clock_request_missing(p_id uuid,p_timestamp timestamptz,p_type text,p_reason text)
RETURNS public.punch_change_requests LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.punch_change_requests; target_day date; type_order int; BEGIN
 IF NOT public.is_active() THEN RAISE EXCEPTION 'Conta não ativada.'; END IF;
 type_order := array_position(ARRAY['entry_1','exit_1','entry_2','exit_2'],p_type);
 IF p_id IS NULL OR p_timestamp IS NULL OR NOT isfinite(p_timestamp) OR type_order IS NULL
 OR p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 5 AND 1000
 THEN RAISE EXCEPTION 'Informe data, horário, marcação e justificativa de 5 a 1000 caracteres.'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
 SELECT * INTO r FROM public.punch_change_requests WHERE id=p_id;
 IF FOUND THEN
 IF r.user_id IS DISTINCT FROM auth.uid() OR r.request_kind<>'missing' OR r.requested_type IS DISTINCT FROM p_type
 OR r.requested_timestamp IS DISTINCT FROM p_timestamp OR r.reason IS DISTINCT FROM trim(p_reason)
 THEN RAISE EXCEPTION 'Identificador já utilizado por outro pedido.'; END IF;
 RETURN r;
 END IF;
 target_day := (p_timestamp AT TIME ZONE 'America/Sao_Paulo')::date;
 IF p_timestamp>now() THEN RAISE EXCEPTION 'Não use data ou horário futuro.'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND attendance_start<=target_day)
 THEN RAISE EXCEPTION 'Data anterior ao início do controle.'; END IF;
 IF EXISTS(SELECT 1 FROM public.time_entries x WHERE x.user_id=auth.uid() AND x.voided_at IS NULL
 AND (x.timestamp AT TIME ZONE 'America/Sao_Paulo')::date=target_day AND x.type=p_type)
 THEN RAISE EXCEPTION 'Já existe essa marcação. Use a opção de corrigir horário registrado.'; END IF;
 IF EXISTS(SELECT 1 FROM public.punch_change_requests WHERE user_id=auth.uid() AND request_kind='missing'
 AND status='pending' AND requested_type=p_type AND (requested_timestamp AT TIME ZONE 'America/Sao_Paulo')::date=target_day)
 THEN RAISE EXCEPTION 'Já existe um pedido pendente para essa marcação e data.'; END IF;
 IF EXISTS(SELECT 1 FROM public.time_entries x WHERE x.user_id=auth.uid() AND x.voided_at IS NULL
 AND (x.timestamp AT TIME ZONE 'America/Sao_Paulo')::date=target_day
 AND ((array_position(ARRAY['entry_1','exit_1','entry_2','exit_2'],x.type)<type_order AND x.timestamp>=p_timestamp)
 OR (array_position(ARRAY['entry_1','exit_1','entry_2','exit_2'],x.type)>type_order AND x.timestamp<=p_timestamp)))
 THEN RAISE EXCEPTION 'Horário fora da ordem das marcações.'; END IF;
 INSERT INTO public.punch_change_requests(id,user_id,entry_id,original_timestamp,original_type,requested_timestamp,requested_type,request_kind,reason)
 VALUES(p_id,auth.uid(),NULL,NULL,p_type,p_timestamp,p_type,'missing',trim(p_reason)) RETURNING * INTO r;
 INSERT INTO public.audit_events(actor_id,entity,entity_id,subject_id,action,reason,after_data)
 VALUES(auth.uid(),'punch_change_requests',r.id,r.user_id,'request_missing',r.reason,to_jsonb(r));
 RETURN r;
END $$;
CREATE OR REPLACE FUNCTION public.clock_review_change(p_id uuid,p_status text,p_notes text)
RETURNS public.punch_change_requests LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE old_r public.punch_change_requests; r public.punch_change_requests; e public.time_entries; BEGIN
 IF NOT public.is_admin() THEN RAISE EXCEPTION 'Acesso restrito ao administrador.'; END IF;
 p_notes := coalesce(trim(p_notes), '');
 IF p_status IS NULL OR p_status NOT IN ('approved','rejected') OR length(p_notes)>1000
 THEN RAISE EXCEPTION 'Informe uma decisão válida e parecer de até 1000 caracteres.'; END IF;
 SELECT * INTO old_r FROM public.punch_change_requests WHERE id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Solicitação inexistente.'; END IF;
 -- Reenvio da mesma decisão após falha de conexão não aplica o ajuste novamente.
 IF old_r.status<>'pending' THEN
 IF old_r.status=p_status AND old_r.reviewed_by=auth.uid() AND old_r.review_notes=trim(p_notes) THEN RETURN old_r; END IF;
 RAISE EXCEPTION 'Solicitação já analisada. Atualize a lista.';
 END IF;
 IF p_status='approved' THEN
 PERFORM pg_advisory_xact_lock(hashtextextended(old_r.user_id::text,0));
 IF old_r.request_kind='missing' THEN
 IF EXISTS(SELECT 1 FROM public.time_entries x WHERE x.user_id=old_r.user_id AND x.voided_at IS NULL
 AND (x.timestamp AT TIME ZONE 'America/Sao_Paulo')::date=(old_r.requested_timestamp AT TIME ZONE 'America/Sao_Paulo')::date AND x.type=old_r.requested_type)
 THEN RAISE EXCEPTION 'Já existe essa marcação no dia solicitado. Recuse o pedido ou revise o ponto existente.'; END IF;
 PERFORM public.clock_adjust(old_r.user_id,NULL,old_r.requested_timestamp,old_r.requested_type,
 'Inclusão aprovada pelo pedido ' || old_r.id::text,false);
 ELSE
 SELECT * INTO e FROM public.time_entries WHERE id=old_r.entry_id FOR UPDATE;
 IF NOT FOUND OR e.voided_at IS NOT NULL OR e.user_id IS DISTINCT FROM old_r.user_id
 OR e.timestamp IS DISTINCT FROM old_r.original_timestamp OR e.type IS DISTINCT FROM old_r.original_type
 OR e.edited_at IS DISTINCT FROM old_r.original_edited_at THEN
 RAISE EXCEPTION 'A marcação mudou após o pedido. Recuse este pedido e solicite um novo.'; END IF;
 PERFORM public.clock_adjust(old_r.user_id,old_r.entry_id,old_r.requested_timestamp,old_r.original_type,
 'Pedido ' || old_r.id::text || ' aprovado.',false);
 END IF;
 END IF;
 UPDATE public.punch_change_requests SET status=p_status,review_notes=trim(p_notes),reviewed_by=auth.uid(),reviewed_at=now()
 WHERE id=p_id RETURNING * INTO r;
 INSERT INTO public.audit_events(actor_id,entity,entity_id,subject_id,action,reason,before_data,after_data)
 VALUES(auth.uid(),'punch_change_requests',r.id,r.user_id,'review_change',trim(p_notes),to_jsonb(old_r),to_jsonb(r));
 RETURN r;
END $$;
CREATE OR REPLACE FUNCTION public.clock_occurrence(p_id uuid,p_date date,p_type text,p_description text,p_attachment text DEFAULT NULL)
RETURNS public.occurrences LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.occurrences; BEGIN
 IF NOT public.is_active() THEN RAISE EXCEPTION 'Conta não ativada.'; END IF;
 p_description := coalesce(trim(p_description), '');
 IF p_id IS NULL OR p_date IS NULL OR p_date > (now() AT TIME ZONE 'America/Sao_Paulo')::date OR length(p_description)>2000 OR (NOT public.is_admin() AND length(p_description)<5) THEN RAISE EXCEPTION 'Confira data e descrição (5 a 2000 caracteres).'; END IF;
 IF p_attachment IS NOT NULL AND (split_part(p_attachment,'/',1) <> auth.uid()::text OR NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='clock-documents' AND name=p_attachment)) THEN RAISE EXCEPTION 'Anexo inválido.'; END IF;
 INSERT INTO public.occurrences(id,user_id,date,type,description,attachment_url,status)
 VALUES(p_id,auth.uid(),p_date,p_type,trim(p_description),p_attachment,'pending') ON CONFLICT(id) DO NOTHING;
 SELECT * INTO r FROM public.occurrences WHERE id=p_id AND user_id=auth.uid();
 IF NOT FOUND THEN RAISE EXCEPTION 'Identificador já utilizado.'; END IF;
 RETURN r;
END $$;

CREATE OR REPLACE FUNCTION public.clock_review(p_id uuid,p_status text,p_notes text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE old_r public.occurrences; r public.occurrences; BEGIN
 IF NOT public.is_admin() THEN RAISE EXCEPTION 'Acesso restrito ao administrador.'; END IF;
 SELECT * INTO old_r FROM public.occurrences WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR old_r.status <> 'pending' THEN RAISE EXCEPTION 'Solicitação inexistente ou já analisada.'; END IF;
 IF old_r.user_id=auth.uid() THEN RAISE EXCEPTION 'Outro administrador deve analisar sua solicitação.'; END IF;
 p_notes := coalesce(trim(p_notes),'');
 IF p_status IS NULL OR p_status NOT IN ('approved','rejected') OR length(p_notes)>1000 THEN RAISE EXCEPTION 'Informe decisão válida e parecer de até 1000 caracteres.'; END IF;
 UPDATE public.occurrences SET status=p_status,admin_notes=trim(p_notes),reviewed_by=auth.uid(),reviewed_at=now() WHERE id=p_id RETURNING * INTO r;
 INSERT INTO public.audit_events(actor_id,entity,entity_id,subject_id,action,reason,before_data,after_data)
 VALUES(auth.uid(),'occurrences',r.id,r.user_id,'review',trim(p_notes),to_jsonb(old_r),to_jsonb(r));
END $$;


REVOKE ALL ON FUNCTION public.clock_request_missing(uuid,timestamptz,text,text), public.clock_review_change(uuid,text,text), public.clock_adjust(uuid,uuid,timestamptz,text,text,boolean), public.clock_review(uuid,text,text), public.clock_occurrence(uuid,date,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.clock_request_missing(uuid,timestamptz,text,text), public.clock_review_change(uuid,text,text), public.clock_adjust(uuid,uuid,timestamptz,text,text,boolean), public.clock_review(uuid,text,text), public.clock_occurrence(uuid,date,text,text,text) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
