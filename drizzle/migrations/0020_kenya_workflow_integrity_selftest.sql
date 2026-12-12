CREATE INDEX erp_bank_statement_company_idx ON public.erp_bank_statements(company_id,created_at DESC);
CREATE INDEX erp_bank_statement_account_idx ON public.erp_bank_statements(account_id);
CREATE INDEX erp_bank_statement_line_company_idx ON public.erp_bank_statement_lines(company_id,transaction_date DESC);
CREATE INDEX erp_purchase_receipt_company_idx ON public.erp_purchase_receipts(company_id,created_at DESC);

CREATE OR REPLACE FUNCTION public.erp_decide_approval(p_document uuid, p_approve boolean, p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE d public.erp_documents; r text;
BEGIN
  SELECT * INTO d FROM public.erp_documents WHERE id=p_document FOR UPDATE;
  IF d.id IS NULL THEN RAISE EXCEPTION 'Document not found'; END IF;
  SELECT role INTO r FROM public.erp_memberships WHERE company_id=d.company_id AND user_id=auth.uid();
  IF r IS NULL OR r<>'owner' THEN RAISE EXCEPTION 'Only a member who owns this company can approve invoices and expenses'; END IF;
  IF d.approval_status<>'pending' OR d.status<>'draft' OR d.kind NOT IN ('invoice','expense') THEN RAISE EXCEPTION 'No pending invoice or expense approval'; END IF;
  IF NOT p_approve AND length(trim(coalesce(p_note,'')))=0 THEN RAISE EXCEPTION 'Rejection reason required'; END IF;
  UPDATE public.erp_documents SET approval_status=CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,approved_by=auth.uid(),approved_at=now(),approval_note=nullif(trim(coalesce(p_note,'')),'') WHERE id=d.id;
  INSERT INTO public.erp_audit_events(company_id,action,record_id,detail) VALUES(d.company_id,CASE WHEN p_approve THEN 'approval_granted' ELSE 'approval_rejected' END,d.id,jsonb_build_object('number',d.number,'note',p_note,'approved_by',auth.uid()));
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_save_tax_code(p_company uuid,p_id uuid,p_name text,p_rate numeric,p_treatment text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r text; tid uuid;
BEGIN
  SELECT role INTO r FROM public.erp_memberships WHERE company_id=p_company AND user_id=auth.uid();
  IF r IS NULL OR r NOT IN ('owner','accountant') THEN RAISE EXCEPTION 'Only company owners and accountants can change tax settings'; END IF;
  IF length(trim(coalesce(p_name,''))) NOT BETWEEN 1 AND 80 OR p_rate<0 OR p_rate>100 OR p_treatment NOT IN ('standard','zero','exempt','non_vat','custom') THEN RAISE EXCEPTION 'Invalid tax code'; END IF;
  IF p_id IS NULL THEN INSERT INTO public.erp_tax_codes(company_id,name,rate,treatment) VALUES(p_company,trim(p_name),p_rate,p_treatment) RETURNING id INTO tid;
  ELSE UPDATE public.erp_tax_codes SET name=trim(p_name),rate=p_rate,treatment=p_treatment WHERE id=p_id AND company_id=p_company RETURNING id INTO tid; END IF;
  IF tid IS NULL THEN RAISE EXCEPTION 'Tax code not found'; END IF;
  INSERT INTO public.erp_audit_events(company_id,action,record_id,detail) VALUES(p_company,'tax_code_saved',tid,jsonb_build_object('name',p_name,'rate',p_rate,'treatment',p_treatment));
  RETURN tid;
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_run_selftest_v2(p_company uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  result text; r text; co uuid; wh uuid; cust uuid; supplier uuid; tax uuid; cash uuid; mpesa uuid;
  inv uuid; pay uuid; crn uuid; refund uuid; exp uuid; so uuid; so_inv uuid; po uuid; receipt uuid; bill uuid;
  statement uuid; statement_pay_line uuid; statement_exp_line uuid; blocked boolean; bad integer; touched uuid[];
  suffix text := floor(random()*1e9)::text; v_item text := 'ZZ_AUTOTEST_SLAB_'||floor(random()*1e9)::text; pur_item text;
BEGIN
  SELECT role INTO r FROM public.erp_memberships WHERE company_id=p_company AND user_id=auth.uid();
  IF r IS NULL OR r<>'owner' THEN RAISE EXCEPTION 'Only the Kenya company owner can run the integrity check'; END IF;
  BEGIN
    SELECT id,warehouse_id INTO co,wh FROM public.erp_companies WHERE id=p_company;
    PERFORM public.erp_initialize(co);
    INSERT INTO public.erp_parties(company_id,kind,name) VALUES(co,'customer','ZZ_AUTOTEST_CUSTOMER_'||suffix) RETURNING id INTO cust;
    INSERT INTO public.erp_parties(company_id,kind,name) VALUES(co,'supplier','ZZ_AUTOTEST_SUPPLIER_'||suffix) RETURNING id INTO supplier;
    SELECT id INTO tax FROM public.erp_tax_codes WHERE company_id=co AND rate=16 LIMIT 1;
    SELECT id INTO cash FROM public.erp_accounts WHERE company_id=co AND code='1000';
    SELECT id INTO mpesa FROM public.erp_accounts WHERE company_id=co AND code='1020';
    PERFORM public.erp_record_stock_movement(co,'receipt',v_item,'Sqm',10,5000,'','A1','AUTOTEST-'||suffix,'',current_date);
    PERFORM public.erp_record_stock_movement(co,'adjustment',v_item,'Sqm',-1,5000,'A1','','AUTOTEST-'||suffix,'Breakage test',current_date);

    inv := public.erp_create_invoice(co,cust,current_date,current_date+30,'autotest',jsonb_build_array(jsonb_build_object('description',v_item,'stock_item',v_item,'quantity',2,'unit','Sqm','unit_price',9000,'discount',0,'tax_code_id',tax)));
    SELECT approval_status='pending' INTO blocked FROM public.erp_documents WHERE id=inv;
    IF NOT blocked THEN RAISE EXCEPTION 'FAIL: new invoice did not enter owner approval'; END IF;
    blocked := false;
    BEGIN PERFORM public.erp_post_invoice(inv); EXCEPTION WHEN others THEN blocked := SQLERRM LIKE '%Owner approval required%'; END;
    IF NOT blocked THEN RAISE EXCEPTION 'FAIL: unapproved invoice was not blocked by the owner-approval gate'; END IF;
    PERFORM public.erp_decide_approval(inv,true,'autotest approval');
    PERFORM public.erp_post_invoice(inv);
    pay := public.erp_record_payment(inv,mpesa,1000,current_date,'AUTOTEST-PAY-'||suffix);
    crn := public.erp_credit_invoice(inv,'autotest reversal',current_date);
    refund := public.erp_refund_customer(crn,cash,1000,current_date,'AUTOTEST-REF-'||suffix);

    so := public.erp_create_sales_order(co,cust,current_date,current_date+7,'autotest',jsonb_build_array(jsonb_build_object('description','Service','stock_item','','quantity',1,'unit','Job','unit_price',500,'discount',0,'tax_code_id',tax)));
    so_inv := public.erp_convert_sales_order(so,current_date);
    IF NOT EXISTS(SELECT 1 FROM public.erp_documents WHERE id=so_inv AND approval_status='pending') THEN RAISE EXCEPTION 'FAIL: converted invoice bypassed approval'; END IF;

    exp := public.erp_create_expense(co,NULL,current_date,'AUTOTEST-EXP-'||suffix,'autotest',jsonb_build_array(jsonb_build_object('description','Fuel','stock_item','','quantity',1,'unit','Each','unit_price',1000,'discount',0,'tax_code_id',tax)));
    blocked := false;
    BEGIN PERFORM public.erp_post_expense(exp,mpesa); EXCEPTION WHEN others THEN blocked := SQLERRM LIKE '%Owner approval required%'; END;
    IF NOT blocked THEN RAISE EXCEPTION 'FAIL: unapproved expense was not blocked by the owner-approval gate'; END IF;
    PERFORM public.erp_decide_approval(exp,true,'autotest approval');
    PERFORM public.erp_post_expense(exp,mpesa);

    pur_item := v_item||'_PUR';
    po := public.erp_create_purchase_order(co,supplier,current_date,current_date+7,'autotest',jsonb_build_array(jsonb_build_object('description',pur_item,'stock_item',pur_item,'quantity',2,'unit','Sqm','unit_price',2000,'discount',0,'tax_code_id',tax)));
    IF EXISTS(SELECT 1 FROM public.erp_journals WHERE source_document_id=po) THEN RAISE EXCEPTION 'FAIL: purchase order commitment incorrectly posted to ledger'; END IF;
    receipt := public.erp_receive_purchase_delivery(po,'AUTOTEST-DEL-'||suffix,current_date,'B1');
    bill := public.erp_create_matched_bill(po,'AUTOTEST-BILL-'||suffix,current_date,current_date+30);
    IF NOT EXISTS(SELECT 1 FROM public.erp_documents WHERE id=bill AND status='draft' AND match_status='matched' AND purchase_receipt_id=receipt) THEN RAISE EXCEPTION 'FAIL: supplier bill was not matched to its delivery'; END IF;
    PERFORM public.erp_post_matched_purchase_bill(bill);
    IF NOT EXISTS(SELECT 1 FROM public.erp_journals j JOIN public.erp_journal_lines l ON l.journal_id=j.id JOIN public.erp_accounts a ON a.id=l.account_id WHERE j.source_document_id=bill AND a.code='2010' AND l.debit=4000) THEN RAISE EXCEPTION 'FAIL: matched bill did not reverse GRNI'; END IF;

    statement := public.erp_import_bank_statement(co,mpesa,'AUTOTEST STATEMENT '||suffix,current_date,current_date,5000,4840,jsonb_build_array(
      jsonb_build_object('date',current_date,'reference','AUTOTEST-PAY-'||suffix,'description','Customer receipt','amount',1000),
      jsonb_build_object('date',current_date,'reference','AUTOTEST-EXP-'||suffix,'description','Expense payment','amount',-1160)));
    SELECT id INTO statement_pay_line FROM public.erp_bank_statement_lines WHERE statement_id=statement AND amount=1000;
    SELECT id INTO statement_exp_line FROM public.erp_bank_statement_lines WHERE statement_id=statement AND amount=-1160;
    PERFORM public.erp_reconcile_statement_line(statement_pay_line,pay,NULL);
    PERFORM public.erp_reconcile_statement_line(statement_exp_line,NULL,exp);
    SELECT count(*) INTO bad FROM public.erp_bank_statement_lines WHERE statement_id=statement AND status='reconciled';
    IF bad<>2 THEN RAISE EXCEPTION 'FAIL: exact payment and expense reconciliation did not persist'; END IF;

    SELECT array_agg(id) INTO touched FROM public.erp_journals WHERE company_id=co AND (source_document_id IN (inv,crn,exp,refund,bill) OR source_payment_id=pay OR source_stock_movement_id IN (SELECT id FROM public.erp_stock_movements WHERE item IN (v_item,pur_item)));
    IF coalesce(array_length(touched,1),0)<9 THEN RAISE EXCEPTION 'FAIL: expected at least 9 workflow journals, got %',coalesce(array_length(touched,1),0); END IF;
    SELECT count(*) INTO bad FROM (SELECT journal_id FROM public.erp_journal_lines WHERE journal_id=ANY(touched) GROUP BY journal_id HAVING sum(debit)<>sum(credit) OR sum(debit)=0)x;
    IF bad>0 THEN RAISE EXCEPTION 'FAIL: % test journals are unbalanced',bad; END IF;
    SELECT count(*) INTO bad FROM (SELECT journal_id FROM public.erp_journal_lines WHERE company_id=co GROUP BY journal_id HAVING sum(debit)<>sum(credit))x;
    IF bad>0 THEN RAISE EXCEPTION 'FAIL: company ledger has % unbalanced journals',bad; END IF;
    SELECT count(*) INTO bad FROM public.erp_documents WHERE id IN (inv,crn,exp,so,so_inv,refund,po,bill) AND (company_id<>co OR currency<>'KES');
    IF bad>0 THEN RAISE EXCEPTION 'FAIL: documents outside Kenya company or not in KES'; END IF;
    SELECT count(*) INTO bad FROM public.erp_journal_lines WHERE journal_id=ANY(touched) AND company_id<>co;
    IF bad>0 THEN RAISE EXCEPTION 'FAIL: ledger lines leaked to another company'; END IF;
    SELECT count(*) INTO bad FROM public.erp_stock_movements WHERE item IN (v_item,pur_item) AND (warehouse_id<>wh OR company_id<>co);
    IF bad>0 THEN RAISE EXCEPTION 'FAIL: stock movement recorded in another location'; END IF;
    SELECT count(*) INTO bad FROM public.erp_bank_statement_lines WHERE statement_id=statement AND company_id<>co;
    IF bad>0 THEN RAISE EXCEPTION 'FAIL: bank statement lines leaked to another company'; END IF;
    RAISE EXCEPTION 'PASS: approvals, invoices, expenses, refunds, stock, purchasing and bank reconciliation are balanced and Kenya-only';
  EXCEPTION WHEN others THEN result := SQLERRM;
  END;
  RETURN jsonb_build_object('passed',result LIKE 'PASS:%','message',result);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.erp_run_selftest_v2(uuid) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.erp_run_selftest_v2(uuid) TO authenticated,service_role;
COMMENT ON FUNCTION public.erp_run_selftest(uuid) IS 'DEPRECATED: replaced by erp_run_selftest_v2 with owner approval, purchasing and reconciliation coverage.';