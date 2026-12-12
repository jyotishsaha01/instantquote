// Phase 4 addendum §22.14. Counts are independent of the report and pricing engine.
export const performanceFixture = [
  { source: "shared", views: 450, enquiries: 60, accepted: 25, age: 1 },
  { source: "inline", views: 360, enquiries: 51, accepted: 21, age: 1 },
  { source: "popup", views: 240, enquiries: 37, accepted: 14, age: 1 },
  { source: "qr", views: 130, enquiries: 18, accepted: 7, age: 6 },
  { source: "button", views: 115, enquiries: 15, accepted: 6, age: 7 },
  { source: "unknown", views: 55, enquiries: 6, accepted: 1, age: 29 },
];

export function seedBusinessPerformance(sql, workspace, actor, { primary, secondary, empty }) {
  const sources = performanceFixture.map(({ source, views, enquiries, accepted, age }) =>
    `('${source}',${views},${enquiries},${accepted},${age})`).join(",");
  sql(`begin;
    insert into public.workspace_quote_forms (workspace_id,id,last_version) values
      ('${workspace}','${secondary}',1), ('${workspace}','${empty}',1);
    insert into public.workspace_quote_versions
      (workspace_id,form_id,version,draft_revision,configuration,business_name,brand_color,currency,published_by)
    select '${workspace}',f.id,1,1,jsonb_build_object('schemaVersion',1,'title',f.title),'Synthetic review studio','#117c70','USD','${actor}'
    from (values ('${secondary}'::uuid,'Studio portraits'), ('${empty}'::uuid,'Commercial photography')) f(id,title);
    update public.workspace_quote_forms set published_version=1 where (workspace_id,id)=('${workspace}','${empty}');

    create temporary table phase414_sources on commit drop as
    select s.*, day.local_day - s.age as local_day, w.time_zone,
      ((day.local_day - s.age)::timestamp at time zone w.time_zone) as starts_at
    from (values ${sources}, ('unknown',1,1,1,30)) s(source,views,enquiries,accepted,age)
    cross join public.workspaces w
    cross join lateral (select (statement_timestamp() at time zone w.time_zone)::date as local_day) day
    where w.id='${workspace}';

    insert into public.workspace_quote_form_visits (workspace_id,form_id,local_date,viewed_at,visit_digest,analytics_source)
    select '${workspace}',case when s.source='shared' and n <= 100 then '${secondary}'::uuid else '${primary}'::uuid end,
      s.local_day,s.starts_at,sha256(convert_to(gen_random_uuid()::text,'UTF8')),s.source
    from phase414_sources s cross join lateral generate_series(1,s.views) n;

    create temporary table phase414_enquiries on commit drop as
    select s.*, n, gen_random_uuid() as id
    from phase414_sources s cross join lateral generate_series(1,s.enquiries) n;
    insert into public.workspace_quote_enquiries
      (workspace_id,id,form_id,quote_version,submission_key,request_hash,customer_name,customer_email,
       quote_title,answers,line_items,total_cents,currency,pricing_engine_version,created_at,analytics_source)
    select '${workspace}',e.id,case when e.source='shared' and e.n <= 10 then '${secondary}'::uuid else '${primary}'::uuid end,
      1,gen_random_uuid(),repeat('a',64),'Synthetic review customer','analytics@example.test','Review generator',
      '[]','[]',25000,'USD',1,e.starts_at,e.source
    from phase414_enquiries e;

    insert into public.workspace_quotation_versions
      (workspace_id,enquiry_id,issued_by,issued_at,valid_until,terms,total_cents,currency,snapshot)
    select '${workspace}',e.id,'${actor}',e.starts_at,e.local_day+100,'Synthetic review fixture',25000,'USD',
      jsonb_build_object('timeZone',e.time_zone)
    from phase414_enquiries e where (e.source='shared' and (e.n <= 5 or e.n between 11 and 30))
      or (e.source<>'shared' and e.n <= e.accepted);
    insert into public.workspace_quotation_acceptances
      (workspace_id,quotation_id,revision,accepted_at,total_cents,currency,terms_acknowledged)
    select q.workspace_id,q.id,q.revision,
      case when e.age=30 then q.issued_at else q.issued_at + make_interval(days => e.age - 1) end,
      q.total_cents,q.currency,true
    from public.workspace_quotation_versions q join phase414_enquiries e on q.enquiry_id=e.id
    where q.workspace_id='${workspace}';
    commit;`);
}
