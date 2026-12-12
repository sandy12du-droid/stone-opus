CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid,_role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT _user_id=(SELECT auth.uid()) AND EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_user_id AND role=_role);
$$;
CREATE OR REPLACE FUNCTION public.is_staff(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT _user_id=(SELECT auth.uid()) AND EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_user_id AND role IN ('admin','staff','manager','sales','production','logistics'));
$$;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid,public.app_role),public.is_staff(uuid) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid,public.app_role),public.is_staff(uuid) TO authenticated,service_role;
ALTER POLICY "auth read stone_projects" ON public.stone_projects USING(public.is_staff((SELECT auth.uid())));
ALTER POLICY "auth read stone_work_orders" ON public.stone_work_orders USING(public.is_staff((SELECT auth.uid())));