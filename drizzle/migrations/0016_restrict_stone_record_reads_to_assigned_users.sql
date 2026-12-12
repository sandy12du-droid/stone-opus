ALTER POLICY "auth read stone_shipment_events" ON public.stone_shipment_events
  USING (EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = (SELECT auth.uid())));

ALTER POLICY "auth read stone_quotation_events" ON public.stone_quotation_events
  USING (EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = (SELECT auth.uid())));

ALTER POLICY "auth read stone_shipment_items" ON public.stone_shipment_items
  USING (EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = (SELECT auth.uid())));

ALTER POLICY "auth read stone_projects" ON public.stone_projects
  USING (EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = (SELECT auth.uid())));

ALTER POLICY "auth read stone_slabs" ON public.stone_slabs
  USING (EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = (SELECT auth.uid())));

ALTER POLICY "auth read stone_quotation_items" ON public.stone_quotation_items
  USING (EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = (SELECT auth.uid())));

ALTER POLICY "auth read stone_production_events" ON public.stone_production_events
  USING (EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = (SELECT auth.uid())));

ALTER POLICY "auth read stone_quotations" ON public.stone_quotations
  USING (EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = (SELECT auth.uid())));

ALTER POLICY "auth read stone_work_orders" ON public.stone_work_orders
  USING (EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = (SELECT auth.uid())));

ALTER POLICY "auth read stone_shipments" ON public.stone_shipments
  USING (EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = (SELECT auth.uid())));

DROP POLICY "Warehouses are publicly readable" ON public.stone_warehouses;
CREATE POLICY "authorized read stone_warehouses" ON public.stone_warehouses
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = (SELECT auth.uid())));
REVOKE SELECT ON public.stone_warehouses FROM anon;