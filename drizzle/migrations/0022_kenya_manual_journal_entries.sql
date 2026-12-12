CREATE OR REPLACE FUNCTION public.erp_post_manual_journal(p_company uuid, p_date date, p_description text, p_lines jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j uuid; l jsonb; dr numeric; cr numeric; tdr numeric := 0; tcr numeric := 0; n integer := 0; acc uuid;
BEGIN
  IF NOT public.erp_access(p_company, true) THEN RAISE EXCEPTION 'Company accounting access required'; END IF;
  IF p_date IS NULL THEN RAISE EXCEPTION 'Journal date required'; END IF;
  IF length(trim(coalesce(p_description,''))) = 0 OR length(p_description) > 300 THEN RAISE EXCEPTION 'Description required (max 300 characters)'; END IF;
  IF jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 2 OR jsonb_array_length(p_lines) > 50 THEN RAISE EXCEPTION 'A journal needs between 2 and 50 lines'; END IF;
  FOR l IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    acc := (l->>'account_id')::uuid;
    dr := round(coalesce((l->>'debit')::numeric,0),2); cr := round(coalesce((l->>'credit')::numeric,0),2);
    IF dr < 0 OR cr < 0 OR (dr > 0) = (cr > 0) THEN RAISE EXCEPTION 'Each line must have either a debit or a credit amount'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.erp_accounts WHERE id = acc AND company_id = p_company) THEN RAISE EXCEPTION 'Account does not belong to this company'; END IF;
    tdr := tdr + dr; tcr := tcr + cr; n := n + 1;
  END LOOP;
  IF tdr <> tcr THEN RAISE EXCEPTION 'Debits (%) must equal credits (%)', tdr, tcr; END IF;
  INSERT INTO public.erp_journals(company_id, description, journal_date) VALUES (p_company, 'Manual: '||trim(p_description), p_date) RETURNING id INTO j;
  INSERT INTO public.erp_journal_lines(company_id, journal_id, account_id, debit, credit)
  SELECT p_company, j, (x->>'account_id')::uuid, round(coalesce((x->>'debit')::numeric,0),2), round(coalesce((x->>'credit')::numeric,0),2) FROM jsonb_array_elements(p_lines) x;
  INSERT INTO public.erp_audit_events(company_id, user_id, action, record_id, detail)
  VALUES (p_company, auth.uid(), 'manual_journal_posted', j, jsonb_build_object('total', tdr, 'lines', n, 'date', p_date));
  RETURN j;
END $$;
REVOKE EXECUTE ON FUNCTION public.erp_post_manual_journal(uuid,date,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.erp_post_manual_journal(uuid,date,text,jsonb) TO authenticated;