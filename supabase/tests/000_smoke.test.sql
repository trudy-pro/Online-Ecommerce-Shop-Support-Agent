-- Confirms the pgTAP runner works. Real schema tests arrive with PR 3.
begin;
select plan(2);

select has_schema('public');
select ok(current_setting('server_version_num')::int >= 170000, 'Postgres 17 or newer');

select * from finish();
rollback;
