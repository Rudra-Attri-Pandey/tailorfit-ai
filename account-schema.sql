-- Review only. Apply only after approval. New empty tables; no legacy data copy.
begin;
create table public.tailorfit_analyses_firebase_accounts (like public.tailorfit_analyses including defaults including constraints including indexes);
alter table public.tailorfit_analyses_firebase_accounts add column owner_id text not null default (auth.jwt()->>'sub');
alter table public.tailorfit_analyses_firebase_accounts alter column user_id type text using user_id::text;
alter table public.tailorfit_analyses_firebase_accounts alter column user_id set not null;
alter table public.tailorfit_analyses_firebase_accounts add check(user_id=owner_id);
alter table public.tailorfit_analyses_firebase_accounts enable row level security;
alter table public.tailorfit_analyses_firebase_accounts force row level security;
revoke all on public.tailorfit_analyses_firebase_accounts from public, anon, authenticated;
grant select,insert,update,delete on public.tailorfit_analyses_firebase_accounts to anon,authenticated;
create index on public.tailorfit_analyses_firebase_accounts(owner_id);
create policy owner_select on public.tailorfit_analyses_firebase_accounts for select to anon,authenticated using ((select auth.jwt()->>'iss')='https://securetoken.google.com/void-reformer-auth' and (select auth.jwt()->>'aud')='void-reformer-auth' and (select auth.jwt()->'firebase'->>'sign_in_provider')='google.com' and (select auth.jwt()->>'email_verified')='true' and (select auth.jwt()->>'sub')=owner_id);
create policy owner_insert on public.tailorfit_analyses_firebase_accounts for insert to anon,authenticated with check ((select auth.jwt()->>'iss')='https://securetoken.google.com/void-reformer-auth' and (select auth.jwt()->>'aud')='void-reformer-auth' and (select auth.jwt()->'firebase'->>'sign_in_provider')='google.com' and (select auth.jwt()->>'email_verified')='true' and (select auth.jwt()->>'sub')=owner_id);
create policy owner_update on public.tailorfit_analyses_firebase_accounts for update to anon,authenticated using ((select auth.jwt()->>'iss')='https://securetoken.google.com/void-reformer-auth' and (select auth.jwt()->>'aud')='void-reformer-auth' and (select auth.jwt()->'firebase'->>'sign_in_provider')='google.com' and (select auth.jwt()->>'email_verified')='true' and (select auth.jwt()->>'sub')=owner_id) with check ((select auth.jwt()->>'iss')='https://securetoken.google.com/void-reformer-auth' and (select auth.jwt()->>'aud')='void-reformer-auth' and (select auth.jwt()->'firebase'->>'sign_in_provider')='google.com' and (select auth.jwt()->>'email_verified')='true' and (select auth.jwt()->>'sub')=owner_id);
create policy owner_delete on public.tailorfit_analyses_firebase_accounts for delete to anon,authenticated using ((select auth.jwt()->>'iss')='https://securetoken.google.com/void-reformer-auth' and (select auth.jwt()->>'aud')='void-reformer-auth' and (select auth.jwt()->'firebase'->>'sign_in_provider')='google.com' and (select auth.jwt()->>'email_verified')='true' and (select auth.jwt()->>'sub')=owner_id);
commit;
