DROP POLICY "erp members read their warehouse" ON public.stone_warehouses;
ALTER POLICY "authorized read stone_warehouses" ON public.stone_warehouses USING (
  EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = (SELECT auth.uid()))
  OR id IN (SELECT c.warehouse_id FROM public.erp_companies c JOIN public.erp_memberships m ON m.company_id = c.id WHERE m.user_id = (SELECT auth.uid()))
);