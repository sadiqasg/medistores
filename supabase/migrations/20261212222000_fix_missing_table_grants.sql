-- Grant missing table and function privileges to authenticated and service_role
-- for tables and policies introduced after the initial migration.

GRANT SELECT, INSERT, UPDATE, DELETE ON public.customers TO authenticated;
GRANT ALL ON public.customers TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.customer_transactions TO authenticated;
GRANT ALL ON public.customer_transactions TO service_role;

GRANT INSERT, UPDATE, DELETE ON public.user_roles TO authenticated;
GRANT UPDATE, DELETE ON public.inventory_transactions TO authenticated;
GRANT DELETE ON public.sales TO authenticated;

REVOKE ALL ON FUNCTION public.record_sale(
  date,
  text,
  public.payment_method,
  public.payment_status,
  numeric,
  text,
  jsonb,
  uuid
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.record_sale(
  date,
  text,
  public.payment_method,
  public.payment_status,
  numeric,
  text,
  jsonb,
  uuid
) TO authenticated;
