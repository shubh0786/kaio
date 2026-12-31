-- Kaio Phase 1 core schema (config later: no project exists yet).
-- Apply with: supabase db push  (after owner creates the project,
-- Sydney region, and confirms Pro before the first live store).
-- Rules from the multi-store brief section 3:
--  * records are append-only: no UPDATE/DELETE policy for any role;
--    corrections are new rows with amends_id + reason; voids are new
--    rows with void_of_id + reason and stay visible.
--  * permissions enforced in row-level security, not only in the UI.
--  * sickness payloads: recorder + that store's managers/owners only
--    (enforced in the record SELECT policy below via kind check).
--  * every record carries person, device, role, recorded_at, synced_at.

create extension if not exists pgcrypto;

create table organisation (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table store (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisation(id),
  name text not null,
  -- Food Control Plan fields (MPI R6) filled at onboarding/import.
  plan_operator text,
  plan_reference text,
  verification_due date,
  created_at timestamptz not null default now()
);

create table person (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique, -- null for PIN-only staff
  display_name text not null,
  email text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create type membership_role as enum ('staff','shift_lead','manager','owner','franchisor','admin','verifier');

create table membership (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references person(id),
  store_id uuid references store(id),
  organisation_id uuid references organisation(id),
  role membership_role not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (store_id is not null or organisation_id is not null)
);

create table device (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references store(id),
  label text not null,
  enrolled_at timestamptz not null default now(),
  revoked_at timestamptz
);

create table record (
  id uuid primary key, -- device-generated UUID; idempotent insert
  store_id uuid not null references store(id),
  person_id uuid references person(id),
  device_id uuid references device(id),
  role_used membership_role not null,
  kind text not null,
  payload jsonb not null,
  amends_id uuid references record(id),
  amend_reason text,
  void_of_id uuid references record(id),
  void_reason text,
  recorded_at timestamptz not null,
  synced_at timestamptz not null default now(),
  check (amends_id is null or amend_reason is not null),
  check (void_of_id is null or void_reason is not null)
);
create index record_store_synced on record (store_id, synced_at);
create index record_store_kind on record (store_id, kind, recorded_at);

create table corrective_action (
  id uuid primary key default gen_random_uuid(),
  record_id uuid not null references record(id),
  store_id uuid not null references store(id),
  problem text not null,
  immediate_fix text not null,
  prevention text not null,
  unsafe_food_handled text not null,
  closed_by uuid references person(id),
  closed_at timestamptz,
  created_at timestamptz not null default now()
);

create table attachment (
  id uuid primary key default gen_random_uuid(),
  record_id uuid not null references record(id),
  store_id uuid not null references store(id),
  storage_path text not null,
  content_type text not null,
  created_at timestamptz not null default now()
);

create table audit_event (
  id uuid primary key default gen_random_uuid(),
  store_id uuid references store(id),
  actor_person_id uuid references person(id),
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table access_grant (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references store(id),
  person_id uuid not null references person(id),
  purpose text not null, -- e.g. 'verifier'
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table brand_theme (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid references organisation(id),
  store_id uuid references store(id),
  logo_path text,
  primary_colour text,
  created_at timestamptz not null default now()
);

-- Helpers -------------------------------------------------------------
create or replace function current_person_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from person where auth_user_id = auth.uid() and active
$$;

create or replace function has_store_role(p_store uuid, p_roles membership_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from membership m
    where m.person_id = current_person_id()
      and m.active and m.role = any(p_roles)
      and (m.store_id = p_store
           or m.organisation_id = (select organisation_id from store where id = p_store))
  )
$$;

-- Row-level security ----------------------------------------------------
alter table organisation enable row level security;
alter table store enable row level security;
alter table person enable row level security;
alter table membership enable row level security;
alter table device enable row level security;
alter table record enable row level security;
alter table corrective_action enable row level security;
alter table attachment enable row level security;
alter table audit_event enable row level security;
alter table access_grant enable row level security;
alter table brand_theme enable row level security;

-- Records: members of the store can read (sickness restricted),
-- members can insert their own; NO update/delete policy exists for
-- any role, and privileges are revoked as a second line of defence.
create policy record_select on record for select using (
  has_store_role(store_id, array['staff','shift_lead','manager','owner']::membership_role[])
  and (
    kind <> 'sickness'
    or person_id = current_person_id()
    or has_store_role(store_id, array['manager','owner']::membership_role[])
  )
  or exists (
    select 1 from access_grant g
    where g.store_id = record.store_id
      and g.person_id = current_person_id()
      and g.expires_at > now()
      and record.kind <> 'sickness'
  )
);
create policy record_insert on record for insert with check (
  has_store_role(store_id, array['staff','shift_lead','manager','owner']::membership_role[])
  and (device_id is null or exists (
    select 1 from device d where d.id = device_id and d.store_id = record.store_id and d.revoked_at is null
  ))
);
revoke update, delete on record from anon, authenticated;

create policy store_select on store for select using (
  has_store_role(id, array['staff','shift_lead','manager','owner','franchisor']::membership_role[])
);
create policy person_select on person for select using (id = current_person_id());
create policy membership_select on membership for select using (person_id = current_person_id());
create policy device_select on device for select using (
  has_store_role(store_id, array['manager','owner']::membership_role[])
);
create policy corrective_select on corrective_action for select using (
  has_store_role(store_id, array['staff','shift_lead','manager','owner']::membership_role[])
);
create policy corrective_insert on corrective_action for insert with check (
  has_store_role(store_id, array['staff','shift_lead','manager','owner']::membership_role[])
);
-- Closing an action is manager/owner only.
create policy corrective_close on corrective_action for update
  using (has_store_role(store_id, array['manager','owner']::membership_role[]))
  with check (has_store_role(store_id, array['manager','owner']::membership_role[]));
create policy attachment_select on attachment for select using (
  has_store_role(store_id, array['staff','shift_lead','manager','owner']::membership_role[])
);
create policy audit_select on audit_event for select using (
  store_id is not null and has_store_role(store_id, array['manager','owner']::membership_role[])
);
create policy grant_select on access_grant for select using (person_id = current_person_id());
create policy brand_select on brand_theme for select using (true);

-- TODO at config time (owner decisions D2/D4/D6): pgTAP tests proving
-- store A cannot read store B, staff cannot close actions or read
-- sickness, revoked device insert is rejected, verifier grant expiry.
