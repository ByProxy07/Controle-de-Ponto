-- Calendário de Salvador e abonos. Executar no Supabase atual.
BEGIN;
CREATE TABLE IF NOT EXISTS public.work_calendar (
 id uuid PRIMARY KEY, user_id uuid REFERENCES public.profiles(id),
 start_date date NOT NULL, end_date date NOT NULL,
 kind text NOT NULL CHECK(kind IN ('holiday','off','credit','compensation','notice')),
 title text NOT NULL, minutes integer NOT NULL DEFAULT 0 CHECK(minutes BETWEEN 0 AND 1440),
 source text NOT NULL DEFAULT '', created_by uuid REFERENCES public.profiles(id),
 created_at timestamptz NOT NULL DEFAULT now(), cancelled_at timestamptz,
 CHECK(end_date>=start_date AND end_date-start_date<=366),
 CHECK((kind='credit' AND minutes>0) OR (kind<>'credit' AND minutes=0))
);
ALTER TABLE public.work_calendar ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.work_calendar FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.work_calendar TO authenticated;
DROP POLICY IF EXISTS calendar_read ON public.work_calendar;
CREATE POLICY calendar_read ON public.work_calendar FOR SELECT TO authenticated
USING(public.is_active() AND (public.is_admin() OR user_id IS NULL OR user_id=auth.uid()));
CREATE OR REPLACE FUNCTION public.clock_calendar_save(p_id uuid,p_user uuid,p_start date,p_end date,p_kind text,p_title text,p_minutes integer,p_source text)
RETURNS public.work_calendar LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.work_calendar; BEGIN
 IF NOT public.is_admin() THEN RAISE EXCEPTION 'Acesso restrito ao coordenador ativo.'; END IF;
 IF p_id IS NULL OR p_start IS NULL OR p_end IS NULL OR NOT isfinite(p_start) OR NOT isfinite(p_end)
 OR p_end<p_start OR p_end-p_start>366 OR p_kind IS NULL OR p_kind NOT IN ('holiday','off','credit','compensation','notice')
 OR p_minutes IS NULL OR p_minutes NOT BETWEEN 0 AND 1440
 OR (p_kind='credit' AND p_minutes=0) OR (p_kind<>'credit' AND p_minutes<>0)
 THEN RAISE EXCEPTION 'Confira período, tratamento e quantidade de horas.'; END IF;
 p_title := coalesce(nullif(trim(p_title),''),'Lançamento do calendário'); p_source:=coalesce(trim(p_source),'');
 IF length(p_title)>160 OR length(p_source)>1000 THEN RAISE EXCEPTION 'Nome ou observação muito longos.'; END IF;
 IF p_user IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=p_user) THEN RAISE EXCEPTION 'Colaborador inexistente.'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_id::text,0));
 SELECT * INTO r FROM public.work_calendar WHERE id=p_id;
 IF FOUND THEN
 IF r.user_id IS DISTINCT FROM p_user OR r.start_date<>p_start OR r.end_date<>p_end OR r.kind<>p_kind OR r.title<>p_title
 OR r.minutes<>p_minutes OR r.source<>p_source OR r.created_by IS DISTINCT FROM auth.uid() OR r.cancelled_at IS NOT NULL
 THEN RAISE EXCEPTION 'Identificador já utilizado. Atualize a tela.'; END IF;
 RETURN r;
 END IF;
 INSERT INTO public.work_calendar(id,user_id,start_date,end_date,kind,title,minutes,source,created_by)
 VALUES(p_id,p_user,p_start,p_end,p_kind,p_title,p_minutes,p_source,auth.uid()) RETURNING * INTO r;
 INSERT INTO public.audit_events(actor_id,entity,entity_id,subject_id,action,reason,after_data)
 VALUES(auth.uid(),'work_calendar',r.id,p_user,'calendar_add',p_source,to_jsonb(r));
 RETURN r;
END $$;
CREATE OR REPLACE FUNCTION public.clock_calendar_cancel(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE old_r public.work_calendar; r public.work_calendar; BEGIN
 IF NOT public.is_admin() THEN RAISE EXCEPTION 'Acesso restrito ao coordenador ativo.'; END IF;
 SELECT * INTO old_r FROM public.work_calendar WHERE id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Lançamento inexistente.'; END IF;
 IF old_r.cancelled_at IS NOT NULL THEN RETURN; END IF;
 UPDATE public.work_calendar SET cancelled_at=now() WHERE id=p_id RETURNING * INTO r;
 INSERT INTO public.audit_events(actor_id,entity,entity_id,subject_id,action,reason,before_data,after_data)
 VALUES(auth.uid(),'work_calendar',r.id,r.user_id,'calendar_cancel','',to_jsonb(old_r),to_jsonb(r));
END $$;
REVOKE ALL ON FUNCTION public.clock_calendar_save(uuid,uuid,date,date,text,text,integer,text),public.clock_calendar_cancel(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.clock_calendar_save(uuid,uuid,date,date,text,text,integer,text),public.clock_calendar_cancel(uuid) TO authenticated;

-- Somente datas de 2026, sem inferir pontos facultativos de outros poderes.
INSERT INTO public.work_calendar(id,start_date,end_date,kind,title,source) VALUES('20260000-0000-4000-8000-000000000001','2026-01-01','2026-01-01','holiday','Confraternização Universal','Portaria MGI 11.460/2025: somente feriados nacionais. Pontos facultativos federais não importados.') ON CONFLICT(id) DO NOTHING;
INSERT INTO public.work_calendar(id,start_date,end_date,kind,title,source) VALUES('20260000-0000-4000-8000-000000000002','2026-04-03','2026-04-03','holiday','Sexta-feira da Paixão','https://www.trf1.jus.br/sjba/avisos/justica-federal-da-bahia-divulga-portaria-de-feriados-e-pontos-facultativos-para-2026 (somente feriados municipais; não se aplica o recesso judiciário)') ON CONFLICT(id) DO NOTHING;
INSERT INTO public.work_calendar(id,start_date,end_date,kind,title,source) VALUES('20260000-0000-4000-8000-000000000003','2026-04-21','2026-04-21','holiday','Tiradentes','Portaria MGI 11.460/2025: somente feriados nacionais. Pontos facultativos federais não importados.') ON CONFLICT(id) DO NOTHING;
INSERT INTO public.work_calendar(id,start_date,end_date,kind,title,source) VALUES('20260000-0000-4000-8000-000000000004','2026-05-01','2026-05-01','holiday','Dia do Trabalho','Portaria MGI 11.460/2025: somente feriados nacionais. Pontos facultativos federais não importados.') ON CONFLICT(id) DO NOTHING;
INSERT INTO public.work_calendar(id,start_date,end_date,kind,title,source) VALUES('20260000-0000-4000-8000-000000000005','2026-06-04','2026-06-04','holiday','Corpus Christi','https://www.trf1.jus.br/sjba/avisos/justica-federal-da-bahia-divulga-portaria-de-feriados-e-pontos-facultativos-para-2026 (somente feriados municipais; não se aplica o recesso judiciário)') ON CONFLICT(id) DO NOTHING;
INSERT INTO public.work_calendar(id,start_date,end_date,kind,title,source) VALUES('20260000-0000-4000-8000-000000000006','2026-06-24','2026-06-24','holiday','São João','https://www.trf1.jus.br/sjba/avisos/justica-federal-da-bahia-divulga-portaria-de-feriados-e-pontos-facultativos-para-2026 (somente feriados municipais; não se aplica o recesso judiciário)') ON CONFLICT(id) DO NOTHING;
INSERT INTO public.work_calendar(id,start_date,end_date,kind,title,source) VALUES('20260000-0000-4000-8000-000000000007','2026-07-02','2026-07-02','holiday','Independência da Bahia','Constituição Estadual: Dois de Julho, data magna da Bahia.') ON CONFLICT(id) DO NOTHING;
INSERT INTO public.work_calendar(id,start_date,end_date,kind,title,source) VALUES('20260000-0000-4000-8000-000000000008','2026-09-07','2026-09-07','holiday','Independência do Brasil','Portaria MGI 11.460/2025: somente feriados nacionais. Pontos facultativos federais não importados.') ON CONFLICT(id) DO NOTHING;
INSERT INTO public.work_calendar(id,start_date,end_date,kind,title,source) VALUES('20260000-0000-4000-8000-000000000009','2026-10-12','2026-10-12','holiday','Nossa Senhora Aparecida','Portaria MGI 11.460/2025: somente feriados nacionais. Pontos facultativos federais não importados.') ON CONFLICT(id) DO NOTHING;
INSERT INTO public.work_calendar(id,start_date,end_date,kind,title,source) VALUES('20260000-0000-4000-8000-000000000010','2026-11-02','2026-11-02','holiday','Finados','Portaria MGI 11.460/2025: somente feriados nacionais. Pontos facultativos federais não importados.') ON CONFLICT(id) DO NOTHING;
INSERT INTO public.work_calendar(id,start_date,end_date,kind,title,source) VALUES('20260000-0000-4000-8000-000000000011','2026-11-15','2026-11-15','holiday','Proclamação da República','Portaria MGI 11.460/2025: somente feriados nacionais. Pontos facultativos federais não importados.') ON CONFLICT(id) DO NOTHING;
INSERT INTO public.work_calendar(id,start_date,end_date,kind,title,source) VALUES('20260000-0000-4000-8000-000000000012','2026-11-20','2026-11-20','holiday','Dia Nacional de Zumbi e da Consciência Negra','Portaria MGI 11.460/2025: somente feriados nacionais. Pontos facultativos federais não importados.') ON CONFLICT(id) DO NOTHING;
INSERT INTO public.work_calendar(id,start_date,end_date,kind,title,source) VALUES('20260000-0000-4000-8000-000000000013','2026-12-08','2026-12-08','holiday','Nossa Senhora da Conceição da Praia','https://www.trf1.jus.br/sjba/avisos/justica-federal-da-bahia-divulga-portaria-de-feriados-e-pontos-facultativos-para-2026 (somente feriados municipais; não se aplica o recesso judiciário)') ON CONFLICT(id) DO NOTHING;
INSERT INTO public.work_calendar(id,start_date,end_date,kind,title,source) VALUES('20260000-0000-4000-8000-000000000014','2026-12-25','2026-12-25','holiday','Natal','Portaria MGI 11.460/2025: somente feriados nacionais. Pontos facultativos federais não importados.') ON CONFLICT(id) DO NOTHING;
INSERT INTO public.work_calendar(id,start_date,end_date,kind,title,source) VALUES
('20260000-0000-4000-8000-000000000101','2026-10-28','2026-10-28','notice','Dia do Servidor — confirmar data de dispensa','Data comemorativa. Não abona horas. A chefia deve cadastrar a data efetivamente autorizada para a SETRE.'),
('20260000-0000-4000-8000-000000000102','2026-02-18','2026-02-18','compensation','Quarta-feira de Cinzas','Decreto estadual 24.344/2026: suspensão com compensação; não é abono.'),
('20260000-0000-4000-8000-000000000103','2026-06-05','2026-06-05','compensation','Expediente após Corpus Christi','Decreto estadual 24.554/2026: suspensão com compensação; não é abono.')
ON CONFLICT(id) DO NOTHING;
INSERT INTO public.work_calendar(id,start_date,end_date,kind,title,source) VALUES
('20260000-0000-4000-8000-000000000104','2026-06-22','2026-06-23','compensation','Expediente anterior ao São João','Decreto estadual 24.576/2026 e anúncio da Casa Civil em 15/06/2026: suspensão com regras de compensação; não é abono.')
ON CONFLICT(id) DO NOTHING;
NOTIFY pgrst, 'reload schema';
COMMIT;
