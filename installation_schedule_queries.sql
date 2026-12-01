-- =====================================================================
-- Installation schedule: ready-to-run SELECT queries
-- Database: NUrul_DB, schema public. Read-only. No query here changes data.
--
-- How the tables join (checked against the data on 30 Nov 2026):
--   installation_jobs.id = installation_jobs.source_invoice_id   (900 of 902 rows)
--   installation_jobs.source_invoice_id = invoice.bubble_id      (738 of 902 match)
--   installation_ops_state.state->'groups'[].jobIds[]       = installation_jobs.id
--   installation_ops_state.state->'jobUpdates' key          = installation_jobs.id
--   installation_ops_state.state->'deliveryRuns'[].jobIds[] = installation_jobs.id
--   installation_seda_approvals.source_invoice_id = installation_jobs.source_invoice_id (334 of 573)
--   job_status_history.installation_job_id = installation_jobs.id
--   warehouse_job_entries.job_ref / warehouse_job_scans.job_ref = installation_jobs.invoice_number
--     (warehouse_job_entries also has 'lorry:<date>|||<deliveryRun id>' refs)
--
-- Dates: the database clock is UTC. "Today" below is the Malaysia date:
--   (now() at time zone 'Asia/Kuala_Lumpur')::date
--
-- Rows are never dropped for bad data. Odd rows get a label column instead
-- (manual/test row, job id not found, no team in planner, ...).
-- Every JSON read is guarded: a missing or wrong-type JSON field gives an
-- empty list or NULL, not an error.
--
-- $1 / $2 are parameters. With the pg-proxy, send them in "params",
-- e.g. "params": ["2026-12-01", "2026-12-07"].
-- =====================================================================


-- =====================================================================
-- 1. SCHEDULE FOR A DATE RANGE, WITH TEAM AND AREA
--    $1 = start date, $2 = end date (inclusive), e.g. '2026-12-01', '2026-12-07'
--    One row per planner visit (a group in installation_ops_state on that date),
--    plus jobs whose installation_date is in range but have no planner group on
--    that date (labelled 'no team in planner').
--    visit_type:
--      main install       = group date is the job's installation_date
--      extra visit        = same job, a different date (return / wiring visit)
--      no team in planner = job date in range, no group for it on that date
--      job id not found   = group points to an id that is not in installation_jobs
-- =====================================================================
with ops as (
  select s.state from installation_ops_state s where s.id = 'default'
),
grp as (
  select
    case when coalesce(g->>'installationDate','') ~ '^\d{4}-\d{2}-\d{2}'
         then left(g->>'installationDate', 10)::date end              as visit_date,
    g->>'id'                                                          as group_id,
    g->>'teamLabel'                                                   as team_label,
    g->>'installationTeam'                                            as installation_team,
    g->>'wiringTeam'                                                  as wiring_team,
    (select string_agg(x, ', ')
       from jsonb_array_elements_text(
              case when jsonb_typeof(g->'supervisors') = 'array'
                   then g->'supervisors' else '[]'::jsonb end) x)     as supervisors,
    g->>'area'                                                        as area,
    g->>'remark'                                                      as group_remark,
    jid                                                               as job_ref
  from ops
  cross join lateral jsonb_array_elements(
         case when jsonb_typeof(ops.state->'groups') = 'array'
              then ops.state->'groups' else '[]'::jsonb end) g
  cross join lateral jsonb_array_elements_text(
         case when jsonb_typeof(g->'jobIds') = 'array'
              then g->'jobIds' else '[]'::jsonb end) jid
),
visit_rows as (
  select visit_date, job_ref, group_id, team_label, installation_team,
         wiring_team, supervisors, area, group_remark
  from grp
  where visit_date between $1::date and $2::date
  union all
  select j.installation_date, j.id, null, null, null, null, null, null, null
  from installation_jobs j
  where j.installation_date between $1::date and $2::date
    and not exists (select 1 from grp
                    where grp.job_ref = j.id
                      and grp.visit_date = j.installation_date)
)
select
  r.visit_date                                       as date,
  case when r.group_id is null                 then 'no team in planner'
       when j.id is null                       then 'job id not found'
       when r.visit_date = j.installation_date then 'main install'
       else 'extra visit' end                        as visit_type,
  j.preferred_installation_time,
  j.invoice_number,
  j.customer_name,
  r.team_label,
  r.installation_team,
  r.wiring_team,
  r.supervisors,
  coalesce(nullif(r.area, ''), j.warehouse_location) as area,
  j.warehouse_location,
  j.installation_date                                as job_installation_date,
  j.schedule_status,
  j.installation_approval_status,
  j.customer_availability_status,
  j.delivery_status,
  j.delivery_date,
  j.arrival_date,
  j.arrival_time,
  j.panel_details,
  j.inverter_battery,
  j.battery_details,
  j.power_output,
  j.stock_details,
  j.remarks,
  j.installation_remarks,
  r.group_remark,
  case when r.job_ref like 'job-%' or r.job_ref like 'test-%'
       then 'manual/test row' else '' end            as is_manual_row,
  r.group_id,
  r.job_ref                                          as job_id
from visit_rows r
left join installation_jobs j on j.id = r.job_ref
order by r.visit_date, r.team_label nulls last,
         j.preferred_installation_time nulls last, j.customer_name;


-- =====================================================================
-- 2. JOBS WAITING FOR DATE APPROVAL OR SEDA APPROVAL
--    Table status = pending_approval_date or pending_seda_approval.
--    Shows the planner's own copy of the status (state->'jobUpdates') side by
--    side, and flags rows where the planner already says date_approved.
-- =====================================================================
with ops as (
  select s.state from installation_ops_state s where s.id = 'default'
),
planner as (
  select e.key as job_id, e.value as v
  from ops
  cross join lateral jsonb_each(
         case when jsonb_typeof(ops.state->'jobUpdates') = 'object'
              then ops.state->'jobUpdates' else '{}'::jsonb end) e
)
select
  j.installation_approval_status                    as table_approval_status,
  p.v->>'installationApprovalStatus'                as planner_approval_status,
  case when p.v->>'installationApprovalStatus' = 'date_approved'
       then 'planner says date_approved' else '' end as planner_flag,
  j.schedule_status                                 as table_schedule_status,
  p.v->>'scheduleStatus'                            as planner_schedule_status,
  case when sa.source_invoice_id is null then 'no SEDA approval record'
       when sa.approved_on is null       then 'SEDA record, no approved_on date'
       else 'SEDA approved' end                     as seda_label,
  sa.approved_on                                    as seda_approved_on,
  sa.first_seen_at                                  as seda_first_seen_at,
  j.installation_date,
  j.preferred_installation_date,
  j.preferred_installation_time,
  j.invoice_number,
  j.customer_name,
  j.customer_availability_status,
  j.delivery_status,
  j.availability_remarks,
  j.remarks,
  case when j.id like 'job-%' or j.id like 'test-%'
       then 'manual/test row' else '' end           as is_manual_row,
  j.id                                              as job_id
from installation_jobs j
left join planner p                       on p.job_id = j.id
left join installation_seda_approvals sa  on sa.source_invoice_id = j.source_invoice_id
where j.installation_approval_status in ('pending_approval_date', 'pending_seda_approval')
order by j.installation_approval_status, j.installation_date nulls last, j.customer_name;


-- =====================================================================
-- 3. APPROVED DATE IN THE NEXT 7 DAYS, NOT YET DELIVERED
--    Window = Malaysia today .. today + 6 (7 calendar days, today included).
--    Change "+ 6" to widen or narrow it.
--    Shows any delivery run in the planner that carries the job.
-- =====================================================================
with today as (
  select (now() at time zone 'Asia/Kuala_Lumpur')::date as d
),
ops as (
  select s.state from installation_ops_state s where s.id = 'default'
),
runs as (
  select jid as job_id,
         coalesce(dr->>'id', '?') || ' (' || coalesce(dr->>'deliveryDate', 'no date')
           || ', ' || coalesce(dr->>'status', 'no status')
           || ', ' || coalesce(dr->>'deliveryTeam', 'no team') || ')' as run_text,
         dr->>'deliveryDate' as run_date
  from ops
  cross join lateral jsonb_array_elements(
         case when jsonb_typeof(ops.state->'deliveryRuns') = 'array'
              then ops.state->'deliveryRuns' else '[]'::jsonb end) dr
  cross join lateral jsonb_array_elements_text(
         case when jsonb_typeof(dr->'jobIds') = 'array'
              then dr->'jobIds' else '[]'::jsonb end) jid
),
runs_agg as (
  select job_id, string_agg(run_text, '; ' order by run_date) as delivery_runs
  from runs group by job_id
)
select
  j.installation_date,
  j.installation_date - t.d                         as days_from_today,
  j.preferred_installation_time,
  j.invoice_number,
  j.customer_name,
  j.delivery_status,
  j.delivery_date,
  j.arrival_date,
  j.arrival_time,
  coalesce(ra.delivery_runs, 'no delivery run in planner') as delivery_runs,
  j.warehouse_location,
  j.panel_details,
  j.inverter_battery,
  j.battery_details,
  j.stock_details,
  j.customer_availability_status,
  j.schedule_status,
  j.remarks,
  case when j.id like 'job-%' or j.id like 'test-%'
       then 'manual/test row' else '' end           as is_manual_row,
  j.id                                              as job_id
from installation_jobs j
cross join today t
left join runs_agg ra on ra.job_id = j.id
where j.installation_approval_status = 'date_approved'
  and j.installation_date between t.d and t.d + 6
  and j.delivery_status is distinct from 'delivered'
order by j.installation_date, j.preferred_installation_time nulls last, j.customer_name;


-- =====================================================================
-- 4. INSTALLATIONS PER MONTH
--    Month = installation_jobs.installation_date.
--    real_jobs / manual_rows split the total (manual = ids like job-% / test-%).
--    main_installs_with_team  = real job with a planner group on its installation_date
--    no_team_in_planner       = real job with no planner group on that date
--    extra_visits             = planner visits in that month on a date other than
--                               the job's installation_date (counted by visit month)
-- =====================================================================
with ops as (
  select s.state from installation_ops_state s where s.id = 'default'
),
grp as (
  select case when coalesce(g->>'installationDate','') ~ '^\d{4}-\d{2}-\d{2}'
              then left(g->>'installationDate', 10)::date end as visit_date,
         jid as job_ref
  from ops
  cross join lateral jsonb_array_elements(
         case when jsonb_typeof(ops.state->'groups') = 'array'
              then ops.state->'groups' else '[]'::jsonb end) g
  cross join lateral jsonb_array_elements_text(
         case when jsonb_typeof(g->'jobIds') = 'array'
              then g->'jobIds' else '[]'::jsonb end) jid
),
jobs as (
  select j.*,
         (j.id like 'job-%' or j.id like 'test-%') as manual,
         exists (select 1 from grp where grp.job_ref = j.id
                 and grp.visit_date = j.installation_date) as has_team
  from installation_jobs j
),
job_months as (
  select coalesce(to_char(installation_date, 'YYYY-MM'), 'no installation date') as month,
         count(*)                                           as all_rows,
         count(*) filter (where not manual)                 as real_jobs,
         count(*) filter (where manual)                     as manual_rows,
         count(*) filter (where not manual and has_team)    as main_installs_with_team,
         count(*) filter (where not manual and not has_team) as no_team_in_planner,
         count(*) filter (where not manual and delivery_status = 'delivered') as delivered
  from jobs group by 1
),
extra_months as (
  select to_char(grp.visit_date, 'YYYY-MM') as month, count(*) as extra_visits
  from grp join installation_jobs j on j.id = grp.job_ref
  where grp.visit_date is not null
    and grp.visit_date is distinct from j.installation_date
  group by 1
)
select coalesce(m.month, e.month) as month,
       coalesce(m.all_rows, 0)                as all_rows,
       coalesce(m.real_jobs, 0)               as real_jobs,
       coalesce(m.manual_rows, 0)             as manual_rows,
       coalesce(m.main_installs_with_team, 0) as main_installs_with_team,
       coalesce(m.no_team_in_planner, 0)      as no_team_in_planner,
       coalesce(m.delivered, 0)               as delivered,
       coalesce(e.extra_visits, 0)            as extra_visits
from job_months m
full join extra_months e on e.month = m.month
order by 1;


-- =====================================================================
-- 5. TO CHECK  (each query: one row per item, total_items = the count)
-- =====================================================================

-- 5a. Install date has passed but delivery_status is not 'delivered'
select count(*) over () as total_items,
       j.installation_date, j.invoice_number, j.customer_name,
       j.delivery_status, j.delivery_date, j.arrival_date,
       j.installation_approval_status, j.schedule_status,
       case when j.id like 'job-%' or j.id like 'test-%'
            then 'manual/test row' else '' end as is_manual_row,
       j.id as job_id
from installation_jobs j
where j.installation_date < (now() at time zone 'Asia/Kuala_Lumpur')::date
  and j.delivery_status is distinct from 'delivered'
order by j.installation_date;

-- 5b. Delivery run in the planner says 'delivered' but the job says not_planned / pending
with ops as (select s.state from installation_ops_state s where s.id = 'default'),
runs as (
  select dr->>'id' as run_id, dr->>'deliveryDate' as run_date, dr->>'status' as run_status, jid
  from ops
  cross join lateral jsonb_array_elements(
         case when jsonb_typeof(ops.state->'deliveryRuns') = 'array'
              then ops.state->'deliveryRuns' else '[]'::jsonb end) dr
  cross join lateral jsonb_array_elements_text(
         case when jsonb_typeof(dr->'jobIds') = 'array'
              then dr->'jobIds' else '[]'::jsonb end) jid
)
select count(*) over () as total_items,
       r.run_id, r.run_date, r.run_status,
       j.delivery_status as job_delivery_status, j.delivery_date as job_delivery_date,
       j.installation_date, j.invoice_number, j.customer_name, j.id as job_id
from runs r
join installation_jobs j on j.id = r.jid
where r.run_status = 'delivered'
  and j.delivery_status in ('not_planned', 'pending')
order by r.run_date, j.customer_name;

-- 5c. History log: when it started and when it stopped (one summary row)
select count(*) as total_items,
       min(h.created_at) as first_entry,
       max(h.created_at) as last_entry,
       (now() at time zone 'Asia/Kuala_Lumpur')::date
         - (max(h.created_at) at time zone 'Asia/Kuala_Lumpur')::date as days_since_last_entry,
       count(distinct h.installation_job_id) as jobs_logged,
       (select count(*) from installation_jobs) as jobs_in_table
from job_status_history h;

-- 5d. Invoice numbers used by more than one job
select count(*) over () as total_items,
       j.invoice_number,
       count(*) as jobs_with_this_number,
       string_agg(j.customer_name || ' [' || j.id || ']', ' | ' order by j.customer_name) as jobs
from installation_jobs j
group by j.invoice_number
having count(*) > 1
order by count(*) desc, j.invoice_number;

-- 5e. Manual / test rows mixed in with real jobs
select count(*) over () as total_items,
       j.id as job_id, j.invoice_number, j.customer_name, j.installation_date,
       j.schedule_status, j.installation_approval_status, j.delivery_status, j.remarks
from installation_jobs j
where j.id like 'job-%' or j.id like 'test-%'
order by j.installation_date nulls last, j.customer_name;

-- 5f. Delivered or arrived after the install date
select count(*) over () as total_items,
       case when j.delivery_date > j.installation_date and j.arrival_date > j.installation_date
              then 'delivered and arrived after install'
            when j.delivery_date > j.installation_date then 'delivered after install'
            else 'arrived after install' end as problem,
       j.installation_date, j.delivery_date, j.arrival_date, j.arrival_time,
       j.delivery_status, j.invoice_number, j.customer_name, j.id as job_id
from installation_jobs j
where (j.delivery_status = 'delivered' and j.delivery_date > j.installation_date)
   or j.arrival_date > j.installation_date
order by j.installation_date;

-- 5g. Planner's approval / schedule status (state->'jobUpdates') differs from the table
with ops as (select s.state from installation_ops_state s where s.id = 'default'),
planner as (
  select e.key as job_id, e.value as v
  from ops
  cross join lateral jsonb_each(
         case when jsonb_typeof(ops.state->'jobUpdates') = 'object'
              then ops.state->'jobUpdates' else '{}'::jsonb end) e
)
select count(*) over () as total_items,
       j.installation_approval_status as table_approval_status,
       p.v->>'installationApprovalStatus' as planner_approval_status,
       j.schedule_status as table_schedule_status,
       p.v->>'scheduleStatus' as planner_schedule_status,
       j.installation_date, j.invoice_number, j.customer_name, j.id as job_id
from planner p
join installation_jobs j on j.id = p.job_id
where (p.v->>'installationApprovalStatus') is distinct from j.installation_approval_status
   or (p.v->>'scheduleStatus') is distinct from j.schedule_status
order by j.installation_date nulls last, j.customer_name;

-- 5h. SEDA approvals with no matching job
select count(*) over () as total_items,
       sa.source_invoice_id, sa.approved_on, sa.first_seen_at,
       i.invoice_number as invoice_table_number,
       case when i.bubble_id is null then 'not in invoice table either'
            else 'in invoice table, no installation job' end as label
from installation_seda_approvals sa
left join invoice i on i.bubble_id = sa.source_invoice_id
where not exists (select 1 from installation_jobs j
                  where j.source_invoice_id = sa.source_invoice_id)
order by sa.first_seen_at desc;

-- 5i. Planner group jobIds that do not match any job
with ops as (select s.state from installation_ops_state s where s.id = 'default')
select count(*) over () as total_items,
       g->>'id' as group_id, g->>'name' as group_name,
       g->>'installationDate' as group_date, jid as unmatched_job_id,
       (select j.customer_name from installation_jobs j
         where jid like j.id || '-%' limit 1) as possible_job_without_suffix
from ops
cross join lateral jsonb_array_elements(
       case when jsonb_typeof(ops.state->'groups') = 'array'
            then ops.state->'groups' else '[]'::jsonb end) g
cross join lateral jsonb_array_elements_text(
       case when jsonb_typeof(g->'jobIds') = 'array'
            then g->'jobIds' else '[]'::jsonb end) jid
where not exists (select 1 from installation_jobs j where j.id = jid)
order by g->>'installationDate';
