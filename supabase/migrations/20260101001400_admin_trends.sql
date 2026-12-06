-- Figures for the admin's dashboard. This only reads data.

create function public.admin_trends() returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_today date := app.today(); v_month date := date_trunc('month', app.today())::date;
begin
  perform app.require_admin();
  return jsonb_build_object(
    -- The last 12 months, including months with nothing. A refund counts in the month it was made.
    'months', (select jsonb_agg(jsonb_build_object(
        'month', to_char(m, 'YYYY-MM-DD'),
        'collected', (select coalesce(sum(case when p.status = 'refunded' then -p.amount else p.amount end), 0) from public.payments p
                      where p.status in ('paid','verified','refunded') and p.paid_on >= m::date and p.paid_on < (m + interval '1 month')::date),
        'spent', (select coalesce(sum(c.amount), 0) from public.build_costs c where c.day >= m::date and c.day < (m + interval '1 month')::date))
        order by m)
      from generate_series(v_month - interval '11 months', v_month, interval '1 month') m),
    'overdue', (select jsonb_build_object('amount', coalesce(sum(x.left_to_pay), 0), 'count', count(*)) from (
        select d.amount - app.net_paid(d.id) as left_to_pay from public.payment_dues d
        where d.waived_reason is null and d.due_date < v_today) x where x.left_to_pay > 0),
    'soon', (select jsonb_build_object('amount', coalesce(sum(x.left_to_pay), 0), 'count', count(*)) from (
        select d.amount - app.net_paid(d.id) as left_to_pay from public.payment_dues d
        where d.waived_reason is null and d.due_date between v_today and v_today + 30) x where x.left_to_pay > 0),
    'customers', (select count(*) from public.profiles where active and app.is_customer_role(role)),
    'new_customers', (select count(*) from public.profiles where active and app.is_customer_role(role)
                      and (created_at at time zone 'Asia/Dhaka')::date >= v_month),
    'staff', (select count(*) from public.profiles where active and role = 'staff'),
    'projects', (select coalesce(jsonb_agg(jsonb_build_object(
        'project_id', b.project_id,
        'budget', (select coalesce(sum(value::numeric), 0) from jsonb_each_text(b.budget)),
        'spent', (select coalesce(sum(c.amount), 0) from public.build_costs c where c.project_id = b.project_id))), '[]')
      from public.build_plans b where b.status <> 'finished'));
end $$;

revoke all on function public.admin_trends() from public, anon, authenticated, service_role;
grant execute on function public.admin_trends() to authenticated;
