DROP POLICY "Products are publicly readable" ON public.stone_products;
CREATE POLICY "authorized read stone_products" ON public.stone_products
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = (SELECT auth.uid())));
REVOKE SELECT ON public.stone_products FROM anon;

CREATE OR REPLACE FUNCTION public.erp_require_financial_approval()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.kind IN ('invoice','expense') AND NEW.status = 'draft' THEN
    NEW.approval_status := 'pending';
    NEW.approval_requested_by := auth.uid();
    NEW.approved_by := NULL;
    NEW.approved_at := NULL;
    NEW.approval_note := NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER erp_financial_approval_required
BEFORE INSERT ON public.erp_documents
FOR EACH ROW EXECUTE FUNCTION public.erp_require_financial_approval();

UPDATE public.erp_documents
SET approval_status = 'pending', approval_requested_by = created_by
WHERE kind IN ('invoice','expense') AND status = 'draft' AND approval_status = 'not_required';

CREATE OR REPLACE FUNCTION public.erp_approval_gate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE d public.erp_documents;
BEGIN
  IF NEW.source_document_id IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO d FROM public.erp_documents WHERE id = NEW.source_document_id;
  IF d.kind IN ('invoice','expense') AND d.approval_status <> 'approved' THEN
    RAISE EXCEPTION 'Owner approval required before posting %', d.number;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_decide_approval(p_document uuid, p_approve boolean, p_note text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE d public.erp_documents; r text;
BEGIN
  SELECT * INTO d FROM public.erp_documents WHERE id = p_document FOR UPDATE;
  IF d.id IS NULL THEN RAISE EXCEPTION 'Document not found'; END IF;
  SELECT role INTO r FROM public.erp_memberships WHERE company_id=d.company_id AND user_id=auth.uid();
  IF r <> 'owner' THEN RAISE EXCEPTION 'Only the company owner can approve invoices and expenses'; END IF;
  IF d.approval_status <> 'pending' OR d.status <> 'draft' OR d.kind NOT IN ('invoice','expense') THEN
    RAISE EXCEPTION 'No pending invoice or expense approval';
  END IF;
  IF NOT p_approve AND length(trim(coalesce(p_note,''))) = 0 THEN RAISE EXCEPTION 'Rejection reason required'; END IF;
  UPDATE public.erp_documents
  SET approval_status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
      approved_by=auth.uid(), approved_at=now(), approval_note=nullif(trim(coalesce(p_note,'')),'')
  WHERE id=d.id;
  INSERT INTO public.erp_audit_events(company_id,action,record_id,detail)
  VALUES (d.company_id, CASE WHEN p_approve THEN 'approval_granted' ELSE 'approval_rejected' END, d.id,
    jsonb_build_object('number',d.number,'note',p_note,'approved_by',auth.uid()));
END;
$$;

REVOKE EXECUTE ON FUNCTION public.erp_require_financial_approval() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.erp_require_financial_approval() TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.erp_decide_approval(uuid,boolean,text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.erp_decide_approval(uuid,boolean,text) TO authenticated, service_role;
COMMENT ON COLUMN public.erp_companies.approval_threshold IS 'DEPRECATED: every invoice and expense requires owner approval before posting.';