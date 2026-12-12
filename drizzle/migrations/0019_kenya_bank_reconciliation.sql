CREATE TABLE public.erp_bank_statements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.erp_companies(id),
  account_id uuid NOT NULL REFERENCES public.erp_accounts(id),
  name text NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  opening_balance numeric(18,2) NOT NULL,
  closing_balance numeric(18,2) NOT NULL,
  currency text NOT NULL DEFAULT 'KES' CHECK (currency='KES'),
  imported_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (period_end >= period_start)
);
GRANT SELECT ON public.erp_bank_statements TO authenticated;
GRANT ALL ON public.erp_bank_statements TO service_role;
ALTER TABLE public.erp_bank_statements ENABLE ROW LEVEL SECURITY;
CREATE POLICY erp_bank_statement_read ON public.erp_bank_statements FOR SELECT TO authenticated USING(public.erp_access(company_id,false));
CREATE TRIGGER erp_bank_statement_immutable BEFORE UPDATE OR DELETE ON public.erp_bank_statements FOR EACH ROW EXECUTE FUNCTION public.erp_immutable();

CREATE TABLE public.erp_bank_statement_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.erp_companies(id),
  statement_id uuid NOT NULL REFERENCES public.erp_bank_statements(id) ON DELETE CASCADE,
  transaction_date date NOT NULL,
  reference text,
  description text NOT NULL,
  amount numeric(18,2) NOT NULL CHECK (amount <> 0),
  status text NOT NULL DEFAULT 'unmatched' CHECK (status IN ('unmatched','reconciled')),
  matched_payment_id uuid REFERENCES public.erp_payments(id),
  matched_document_id uuid REFERENCES public.erp_documents(id),
  matched_by uuid,
  matched_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (matched_payment_id IS NULL OR matched_document_id IS NULL)
);
GRANT SELECT ON public.erp_bank_statement_lines TO authenticated;
GRANT ALL ON public.erp_bank_statement_lines TO service_role;
ALTER TABLE public.erp_bank_statement_lines ENABLE ROW LEVEL SECURITY;
CREATE POLICY erp_bank_statement_line_read ON public.erp_bank_statement_lines FOR SELECT TO authenticated USING(public.erp_access(company_id,false));
CREATE INDEX erp_bank_statement_line_statement_idx ON public.erp_bank_statement_lines(statement_id,transaction_date);
CREATE UNIQUE INDEX erp_reconciled_payment_unique ON public.erp_bank_statement_lines(matched_payment_id) WHERE matched_payment_id IS NOT NULL;
CREATE UNIQUE INDEX erp_reconciled_expense_unique ON public.erp_bank_statement_lines(matched_document_id) WHERE matched_document_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.erp_import_bank_statement(p_company uuid,p_account uuid,p_name text,p_start date,p_end date,p_opening numeric,p_closing numeric,p_lines jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public
AS $$
DECLARE statement_id uuid; row jsonb; movement numeric; total numeric := 0; dt date; amt numeric;
BEGIN
  IF NOT public.erp_access(p_company,true) THEN RAISE EXCEPTION 'Company accounting access required'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.erp_accounts WHERE id=p_account AND company_id=p_company AND code IN ('1000','1010','1020')) THEN RAISE EXCEPTION 'Select a company Cash, Bank or M-Pesa account'; END IF;
  IF length(trim(coalesce(p_name,'')))=0 OR length(p_name)>120 OR p_end<p_start THEN RAISE EXCEPTION 'Valid statement name and period required'; END IF;
  IF jsonb_typeof(p_lines)<>'array' OR jsonb_array_length(p_lines)=0 OR jsonb_array_length(p_lines)>5000 THEN RAISE EXCEPTION 'Statement must contain between 1 and 5000 lines'; END IF;
  FOR row IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    dt := (row->>'date')::date; amt := round((row->>'amount')::numeric,2);
    IF dt<p_start OR dt>p_end THEN RAISE EXCEPTION 'Statement line date % is outside the selected period',dt; END IF;
    IF amt=0 OR length(trim(coalesce(row->>'description','')))=0 THEN RAISE EXCEPTION 'Every statement line needs a description and non-zero amount'; END IF;
    total := total + amt;
  END LOOP;
  IF abs(round(p_opening+total-p_closing,2))>0.01 THEN RAISE EXCEPTION 'Closing balance must equal opening balance plus statement movements (difference KSh %)',round(p_opening+total-p_closing,2); END IF;
  INSERT INTO public.erp_bank_statements(company_id,account_id,name,period_start,period_end,opening_balance,closing_balance)
  VALUES(p_company,p_account,trim(p_name),p_start,p_end,round(p_opening,2),round(p_closing,2)) RETURNING id INTO statement_id;
  FOR row IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    INSERT INTO public.erp_bank_statement_lines(company_id,statement_id,transaction_date,reference,description,amount)
    VALUES(p_company,statement_id,(row->>'date')::date,nullif(trim(coalesce(row->>'reference','')),''),trim(row->>'description'),round((row->>'amount')::numeric,2));
  END LOOP;
  INSERT INTO public.erp_audit_events(company_id,action,record_id,detail) VALUES(p_company,'bank_statement_imported',statement_id,jsonb_build_object('name',trim(p_name),'lines',jsonb_array_length(p_lines),'movement',total));
  RETURN statement_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_reconcile_statement_line(p_line uuid,p_payment uuid,p_document uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public
AS $$
DECLARE line public.erp_bank_statement_lines; statement public.erp_bank_statements; pay public.erp_payments; doc public.erp_documents; expected numeric;
BEGIN
  IF (p_payment IS NULL) = (p_document IS NULL) THEN RAISE EXCEPTION 'Choose exactly one book transaction to reconcile'; END IF;
  SELECT * INTO line FROM public.erp_bank_statement_lines WHERE id=p_line FOR UPDATE;
  IF line.id IS NULL OR NOT public.erp_access(line.company_id,true) THEN RAISE EXCEPTION 'Company accounting access required'; END IF;
  IF line.status<>'unmatched' THEN RAISE EXCEPTION 'Statement line is already reconciled'; END IF;
  SELECT * INTO statement FROM public.erp_bank_statements WHERE id=line.statement_id AND company_id=line.company_id;
  IF p_payment IS NOT NULL THEN
    SELECT * INTO pay FROM public.erp_payments WHERE id=p_payment AND company_id=line.company_id AND account_id=statement.account_id;
    IF pay.id IS NULL THEN RAISE EXCEPTION 'Payment not found in this company and statement account'; END IF;
    SELECT * INTO doc FROM public.erp_documents WHERE id=pay.document_id AND company_id=line.company_id;
    IF doc.kind NOT IN ('invoice','bill','refund') THEN RAISE EXCEPTION 'Only invoice, bill and refund payments can be reconciled'; END IF;
    expected := CASE WHEN doc.kind='invoice' THEN pay.amount ELSE -pay.amount END;
    IF line.amount<>expected THEN RAISE EXCEPTION 'Amount or direction differs: statement KSh %, book transaction KSh %',line.amount,expected; END IF;
    UPDATE public.erp_bank_statement_lines SET status='reconciled',matched_payment_id=pay.id,matched_by=auth.uid(),matched_at=now() WHERE id=line.id;
  ELSE
    SELECT * INTO doc FROM public.erp_documents WHERE id=p_document AND company_id=line.company_id AND kind='expense' AND status='posted';
    IF doc.id IS NULL THEN RAISE EXCEPTION 'Posted company expense required'; END IF;
    IF NOT EXISTS(SELECT 1 FROM public.erp_journals j JOIN public.erp_journal_lines l ON l.journal_id=j.id WHERE j.source_document_id=doc.id AND l.account_id=statement.account_id AND l.credit=doc.total) THEN RAISE EXCEPTION 'Expense was not paid from this statement account'; END IF;
    expected := -doc.total;
    IF line.amount<>expected THEN RAISE EXCEPTION 'Amount or direction differs: statement KSh %, expense KSh %',line.amount,expected; END IF;
    UPDATE public.erp_bank_statement_lines SET status='reconciled',matched_document_id=doc.id,matched_by=auth.uid(),matched_at=now() WHERE id=line.id;
  END IF;
  INSERT INTO public.erp_audit_events(company_id,action,record_id,detail) VALUES(line.company_id,'bank_line_reconciled',line.id,jsonb_build_object('payment',p_payment,'document',coalesce(p_document,doc.id),'amount',line.amount));
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_unreconcile_statement_line(p_line uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public
AS $$
DECLARE line public.erp_bank_statement_lines; old_payment uuid; old_document uuid;
BEGIN
  SELECT * INTO line FROM public.erp_bank_statement_lines WHERE id=p_line FOR UPDATE;
  IF line.id IS NULL OR NOT public.erp_access(line.company_id,true) THEN RAISE EXCEPTION 'Company accounting access required'; END IF;
  IF line.status<>'reconciled' THEN RAISE EXCEPTION 'Statement line is not reconciled'; END IF;
  old_payment:=line.matched_payment_id; old_document:=line.matched_document_id;
  UPDATE public.erp_bank_statement_lines SET status='unmatched',matched_payment_id=NULL,matched_document_id=NULL,matched_by=NULL,matched_at=NULL WHERE id=line.id;
  INSERT INTO public.erp_audit_events(company_id,action,record_id,detail) VALUES(line.company_id,'bank_line_unreconciled',line.id,jsonb_build_object('payment',old_payment,'document',old_document,'amount',line.amount));
END;
$$;

REVOKE EXECUTE ON FUNCTION public.erp_import_bank_statement(uuid,uuid,text,date,date,numeric,numeric,jsonb),public.erp_reconcile_statement_line(uuid,uuid,uuid),public.erp_unreconcile_statement_line(uuid) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.erp_import_bank_statement(uuid,uuid,text,date,date,numeric,numeric,jsonb),public.erp_reconcile_statement_line(uuid,uuid,uuid),public.erp_unreconcile_statement_line(uuid) TO authenticated,service_role;