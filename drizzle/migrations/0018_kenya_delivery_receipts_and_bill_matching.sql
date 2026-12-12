CREATE TABLE public.erp_purchase_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.erp_companies(id),
  purchase_order_id uuid NOT NULL REFERENCES public.erp_documents(id),
  receipt_number text NOT NULL,
  delivery_note text NOT NULL,
  receipt_date date NOT NULL,
  bin_location text,
  status text NOT NULL DEFAULT 'posted' CHECK (status IN ('posted')),
  total numeric(18,2) NOT NULL CHECK (total >= 0),
  created_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, receipt_number),
  UNIQUE (purchase_order_id)
);
GRANT SELECT ON public.erp_purchase_receipts TO authenticated;
GRANT ALL ON public.erp_purchase_receipts TO service_role;
ALTER TABLE public.erp_purchase_receipts ENABLE ROW LEVEL SECURITY;
CREATE POLICY erp_purchase_receipt_read ON public.erp_purchase_receipts
  FOR SELECT TO authenticated USING (public.erp_access(company_id, false));
CREATE TRIGGER erp_purchase_receipt_immutable BEFORE UPDATE OR DELETE ON public.erp_purchase_receipts
  FOR EACH ROW EXECUTE FUNCTION public.erp_immutable();

ALTER TABLE public.erp_stock_movements ADD COLUMN purchase_receipt_id uuid REFERENCES public.erp_purchase_receipts(id);
ALTER TABLE public.erp_documents ADD COLUMN purchase_receipt_id uuid REFERENCES public.erp_purchase_receipts(id);
ALTER TABLE public.erp_documents ADD COLUMN match_status text NOT NULL DEFAULT 'not_applicable' CHECK (match_status IN ('not_applicable','matched'));
CREATE INDEX erp_stock_purchase_receipt_idx ON public.erp_stock_movements(purchase_receipt_id);
CREATE INDEX erp_document_purchase_receipt_idx ON public.erp_documents(purchase_receipt_id);

CREATE OR REPLACE FUNCTION public.erp_initialize(p_company uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.erp_access(p_company,true) THEN RAISE EXCEPTION 'Company accounting access required'; END IF;
  INSERT INTO public.erp_accounts(company_id,code,name,category) VALUES
    (p_company,'1000','Cash','asset'),(p_company,'1010','Bank','asset'),(p_company,'1020','M-Pesa','asset'),
    (p_company,'1100','Accounts Receivable','asset'),(p_company,'1200','Inventory','asset'),(p_company,'1300','Input VAT','asset'),
    (p_company,'2000','Accounts Payable','liability'),(p_company,'2010','Goods Received Not Invoiced','liability'),
    (p_company,'2100','Output VAT','liability'),(p_company,'3000','Owner Capital','equity'),(p_company,'3100','Retained Earnings','equity'),
    (p_company,'4000','Stone Sales','revenue'),(p_company,'5000','Stone Cost of Goods Sold','cost'),(p_company,'6000','Operating Expenses','expense')
  ON CONFLICT(company_id,code) DO NOTHING;
  INSERT INTO public.erp_tax_codes(company_id,name,rate,treatment) VALUES
    (p_company,'VAT 16%',16,'standard'),(p_company,'Zero-rated',0,'zero'),(p_company,'Exempt',0,'exempt'),(p_company,'Non-VAT',0,'non_vat')
  ON CONFLICT(company_id,name) DO NOTHING;
END;
$$;
INSERT INTO public.erp_accounts(company_id,code,name,category)
SELECT id,'2010','Goods Received Not Invoiced','liability' FROM public.erp_companies
ON CONFLICT(company_id,code) DO NOTHING;

CREATE OR REPLACE FUNCTION public.erp_receive_purchase_delivery(p_po uuid, p_delivery_note text, p_date date, p_bin text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE po public.erp_documents; receipt_id uuid; num text; it record; wh uuid; m uuid; stock_net numeric := 0;
BEGIN
  SELECT * INTO po FROM public.erp_documents WHERE id=p_po FOR UPDATE;
  IF po.id IS NULL OR NOT public.erp_access(po.company_id,true) THEN RAISE EXCEPTION 'Company accounting access required'; END IF;
  IF po.kind <> 'purchase_order' OR po.status <> 'draft' THEN RAISE EXCEPTION 'Only open purchase orders can receive a delivery'; END IF;
  IF length(trim(coalesce(p_delivery_note,''))) = 0 THEN RAISE EXCEPTION 'Supplier delivery note required'; END IF;
  IF EXISTS (SELECT 1 FROM public.erp_purchase_receipts WHERE purchase_order_id=po.id) THEN RAISE EXCEPTION 'This purchase order already has a delivery receipt'; END IF;
  PERFORM public.erp_initialize(po.company_id);
  SELECT warehouse_id INTO wh FROM public.erp_companies WHERE id=po.company_id;
  IF wh IS NULL THEN RAISE EXCEPTION 'Company warehouse required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(po.company_id::text,2));
  num := 'REC-'||to_char(coalesce(p_date,current_date),'YYYY')||'-'||lpad((SELECT count(*)+1 FROM public.erp_purchase_receipts WHERE company_id=po.company_id)::text,6,'0');
  INSERT INTO public.erp_purchase_receipts(company_id,purchase_order_id,receipt_number,delivery_note,receipt_date,bin_location,total)
  VALUES(po.company_id,po.id,num,trim(p_delivery_note),coalesce(p_date,current_date),nullif(trim(p_bin),''),po.subtotal)
  RETURNING id INTO receipt_id;
  FOR it IN SELECT stock_item,unit,sum(quantity) q,sum(net_amount) v FROM public.erp_document_items
    WHERE document_id=po.id AND stock_item IS NOT NULL GROUP BY stock_item,unit LOOP
    INSERT INTO public.erp_stock_movements(company_id,warehouse_id,kind,item,unit,quantity,unit_cost,value,to_bin,reference,document_id,purchase_receipt_id,movement_date)
    VALUES(po.company_id,wh,'receipt',it.stock_item,it.unit,it.q,round(it.v*po.exchange_rate/it.q,2),round(it.v*po.exchange_rate,2),nullif(trim(p_bin),''),num||' / '||trim(p_delivery_note),po.id,receipt_id,coalesce(p_date,current_date))
    RETURNING id INTO m;
    PERFORM public.erp_stock_post(po.company_id,m,'1200','2010',round(it.v*po.exchange_rate,2),'Delivery '||num||' / '||po.number,coalesce(p_date,current_date));
    stock_net := stock_net + round(it.v*po.exchange_rate,2);
  END LOOP;
  UPDATE public.erp_documents SET status='posted',posted_at=now() WHERE id=po.id;
  INSERT INTO public.erp_audit_events(company_id,action,record_id,detail)
  VALUES(po.company_id,'purchase_delivery_posted',receipt_id,jsonb_build_object('purchase_order',po.number,'receipt',num,'delivery_note',trim(p_delivery_note),'inventory_value',stock_net));
  RETURN receipt_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_create_matched_bill(p_po uuid, p_supplier_ref text, p_date date, p_due date)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE po public.erp_documents; receipt public.erp_purchase_receipts; bill uuid; num text;
BEGIN
  SELECT * INTO po FROM public.erp_documents WHERE id=p_po FOR UPDATE;
  IF po.id IS NULL OR NOT public.erp_access(po.company_id,true) THEN RAISE EXCEPTION 'Company accounting access required'; END IF;
  IF po.kind <> 'purchase_order' THEN RAISE EXCEPTION 'Purchase order required'; END IF;
  SELECT * INTO receipt FROM public.erp_purchase_receipts WHERE purchase_order_id=po.id AND status='posted';
  IF receipt.id IS NULL THEN RAISE EXCEPTION 'Post the delivery receipt before creating its bill'; END IF;
  IF EXISTS (SELECT 1 FROM public.erp_documents WHERE original_document_id=po.id AND kind='bill') THEN RAISE EXCEPTION 'This purchase order already has a bill'; END IF;
  IF length(trim(coalesce(p_supplier_ref,'')))=0 THEN RAISE EXCEPTION 'Supplier invoice number required'; END IF;
  IF p_due < coalesce(p_date,current_date) THEN RAISE EXCEPTION 'Bill due date cannot be before its date'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(po.company_id::text,0));
  num := 'BIL-'||to_char(coalesce(p_date,current_date),'YYYY')||'-'||lpad((SELECT count(*)+1 FROM public.erp_documents WHERE company_id=po.company_id)::text,6,'0');
  INSERT INTO public.erp_documents(company_id,kind,number,supplier_reference,party_id,document_date,due_date,currency,exchange_rate,notes,original_document_id,purchase_receipt_id,match_status,subtotal,tax_amount,total)
  VALUES(po.company_id,'bill',num,trim(p_supplier_ref),po.party_id,coalesce(p_date,current_date),p_due,po.currency,po.exchange_rate,'Matched to '||po.number||' / '||receipt.receipt_number,po.id,receipt.id,'matched',po.subtotal,po.tax_amount,po.total)
  RETURNING id INTO bill;
  INSERT INTO public.erp_document_items(company_id,document_id,description,quantity,unit,unit_price,discount,tax_code_id,net_amount,tax_amount,stock_item)
  SELECT company_id,bill,description,quantity,unit,unit_price,discount,tax_code_id,net_amount,tax_amount,stock_item FROM public.erp_document_items WHERE document_id=po.id;
  INSERT INTO public.erp_audit_events(company_id,action,record_id,detail)
  VALUES(po.company_id,'purchase_bill_matched',bill,jsonb_build_object('purchase_order',po.number,'receipt',receipt.receipt_number,'supplier_reference',trim(p_supplier_ref),'total',po.total));
  RETURN bill;
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_post_document(p_document uuid, p_payment_account uuid DEFAULT NULL::uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE d public.erp_documents; j uuid; debit_code text; credit_code text; tax_code text; base_net numeric; base_tax numeric; total numeric; target uuid; stock_net numeric; other_net numeric;
BEGIN
  SELECT * INTO d FROM public.erp_documents WHERE id=p_document FOR UPDATE;
  IF d.id IS NULL OR NOT public.erp_access(d.company_id,true) THEN RAISE EXCEPTION 'Company accounting access required'; END IF;
  IF d.status<>'draft' OR d.kind NOT IN ('invoice','bill','expense') THEN RAISE EXCEPTION 'Only draft invoices, bills or expenses can be posted'; END IF;
  PERFORM public.erp_initialize(d.company_id);
  base_net=round(d.subtotal*d.exchange_rate,2); base_tax=round(d.tax_amount*d.exchange_rate,2); total=base_net+base_tax;
  IF d.kind='invoice' THEN debit_code='1100'; credit_code='4000'; tax_code='2100';
  ELSE debit_code=CASE WHEN d.kind='bill' THEN '1200' ELSE '6000' END; credit_code='2000'; tax_code='1300'; END IF;
  IF d.kind='expense' THEN
    SELECT id INTO target FROM public.erp_accounts WHERE id=p_payment_account AND company_id=d.company_id AND code IN ('1000','1010','1020');
    IF target IS NULL THEN RAISE EXCEPTION 'Expense payment account required'; END IF;
  END IF;
  IF d.kind='bill' AND d.match_status='matched' THEN
    IF NOT EXISTS(SELECT 1 FROM public.erp_purchase_receipts r JOIN public.erp_documents po ON po.id=r.purchase_order_id WHERE r.id=d.purchase_receipt_id AND po.id=d.original_document_id AND r.status='posted') THEN
      RAISE EXCEPTION 'Matched delivery receipt required';
    END IF;
    SELECT coalesce(sum(net_amount) FILTER(WHERE stock_item IS NOT NULL),0),coalesce(sum(net_amount) FILTER(WHERE stock_item IS NULL),0)
    INTO stock_net,other_net FROM public.erp_document_items WHERE document_id=d.id;
    stock_net=round(stock_net*d.exchange_rate,2); other_net=round(other_net*d.exchange_rate,2);
  END IF;
  INSERT INTO public.erp_journals(company_id,source_document_id,description,journal_date) VALUES(d.company_id,d.id,d.number,d.document_date) RETURNING id INTO j;
  IF d.kind='invoice' THEN
    INSERT INTO public.erp_journal_lines(company_id,journal_id,account_id,debit,credit) SELECT d.company_id,j,id,total,0 FROM public.erp_accounts WHERE company_id=d.company_id AND code=debit_code;
    IF base_net>0 THEN INSERT INTO public.erp_journal_lines(company_id,journal_id,account_id,debit,credit) SELECT d.company_id,j,id,0,base_net FROM public.erp_accounts WHERE company_id=d.company_id AND code=credit_code; END IF;
    IF base_tax>0 THEN INSERT INTO public.erp_journal_lines(company_id,journal_id,account_id,debit,credit) SELECT d.company_id,j,id,0,base_tax FROM public.erp_accounts WHERE company_id=d.company_id AND code=tax_code; END IF;
  ELSIF d.kind='bill' AND d.match_status='matched' THEN
    IF stock_net>0 THEN INSERT INTO public.erp_journal_lines(company_id,journal_id,account_id,debit,credit) SELECT d.company_id,j,id,stock_net,0 FROM public.erp_accounts WHERE company_id=d.company_id AND code='2010'; END IF;
    IF other_net>0 THEN INSERT INTO public.erp_journal_lines(company_id,journal_id,account_id,debit,credit) SELECT d.company_id,j,id,other_net,0 FROM public.erp_accounts WHERE company_id=d.company_id AND code='6000'; END IF;
    IF base_tax>0 THEN INSERT INTO public.erp_journal_lines(company_id,journal_id,account_id,debit,credit) SELECT d.company_id,j,id,base_tax,0 FROM public.erp_accounts WHERE company_id=d.company_id AND code='1300'; END IF;
    INSERT INTO public.erp_journal_lines(company_id,journal_id,account_id,debit,credit) SELECT d.company_id,j,id,0,total FROM public.erp_accounts WHERE company_id=d.company_id AND code='2000';
  ELSE
    IF base_net>0 THEN INSERT INTO public.erp_journal_lines(company_id,journal_id,account_id,debit,credit) SELECT d.company_id,j,id,base_net,0 FROM public.erp_accounts WHERE company_id=d.company_id AND code=debit_code; END IF;
    IF base_tax>0 THEN INSERT INTO public.erp_journal_lines(company_id,journal_id,account_id,debit,credit) SELECT d.company_id,j,id,base_tax,0 FROM public.erp_accounts WHERE company_id=d.company_id AND code=tax_code; END IF;
    INSERT INTO public.erp_journal_lines(company_id,journal_id,account_id,debit,credit) SELECT d.company_id,j,id,0,total FROM public.erp_accounts WHERE company_id=d.company_id AND (CASE WHEN d.kind='expense' THEN id=target ELSE code=credit_code END);
  END IF;
  UPDATE public.erp_documents SET status='posted',posted_at=now() WHERE id=d.id;
  INSERT INTO public.erp_audit_events(company_id,action,record_id,detail) VALUES(d.company_id,'document_posted',d.id,jsonb_build_object('journal',j,'base_total',total,'match_status',d.match_status));
  RETURN j;
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_post_matched_purchase_bill(p_bill uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE d public.erp_documents;
BEGIN
  SELECT * INTO d FROM public.erp_documents WHERE id=p_bill;
  IF d.id IS NULL OR d.kind<>'bill' OR d.match_status<>'matched' THEN RAISE EXCEPTION 'Matched supplier bill required'; END IF;
  RETURN public.erp_post_document(p_bill,NULL);
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_receive_purchase_order(p_po uuid, p_supplier_ref text, p_date date, p_bin text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE receipt uuid; bill uuid; terms integer;
BEGIN
  receipt := public.erp_receive_purchase_delivery(p_po,p_supplier_ref,p_date,p_bin);
  SELECT payment_terms INTO terms FROM public.erp_parties p JOIN public.erp_documents po ON po.party_id=p.id WHERE po.id=p_po;
  bill := public.erp_create_matched_bill(p_po,p_supplier_ref,p_date,coalesce(p_date,current_date)+coalesce(terms,30));
  PERFORM public.erp_post_matched_purchase_bill(bill);
  RETURN bill;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.erp_receive_purchase_delivery(uuid,text,date,text), public.erp_create_matched_bill(uuid,text,date,date), public.erp_post_matched_purchase_bill(uuid) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.erp_receive_purchase_delivery(uuid,text,date,text), public.erp_create_matched_bill(uuid,text,date,date), public.erp_post_matched_purchase_bill(uuid) TO authenticated,service_role;