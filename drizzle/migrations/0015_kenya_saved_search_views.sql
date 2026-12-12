CREATE TABLE public.erp_saved_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.erp_companies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 80),
  query text NOT NULL DEFAULT '' CHECK (char_length(query) <= 200),
  record_kind text NOT NULL DEFAULT '' CHECK (record_kind IN ('', 'invoice', 'sales_order', 'expense', 'refund', 'stock', 'ledger', 'credit_note', 'bill', 'purchase_order')),
  from_date date,
  to_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (from_date IS NULL OR to_date IS NULL OR from_date <= to_date),
  UNIQUE (company_id, user_id, name)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.erp_saved_views TO authenticated;
GRANT ALL ON public.erp_saved_views TO service_role;
ALTER TABLE public.erp_saved_views ENABLE ROW LEVEL SECURITY;
CREATE INDEX erp_saved_views_user_idx ON public.erp_saved_views (user_id, company_id, updated_at DESC);
CREATE POLICY "users read own company views" ON public.erp_saved_views FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) AND public.erp_access(company_id, false));
CREATE POLICY "members create own views" ON public.erp_saved_views FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()) AND public.erp_access(company_id, false));
CREATE POLICY "users update own views" ON public.erp_saved_views FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid()) AND public.erp_access(company_id, false))
  WITH CHECK (user_id = (select auth.uid()) AND public.erp_access(company_id, false));
CREATE POLICY "users delete own views" ON public.erp_saved_views FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()) AND public.erp_access(company_id, false));