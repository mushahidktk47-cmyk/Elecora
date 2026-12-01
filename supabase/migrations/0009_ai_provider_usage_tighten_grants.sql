-- P0-3 follow-up: tighten leftover grants on ai_provider_usage.
--
-- Migration 0008 revoked INSERT from anon/authenticated and granted
-- it only to service_role, but live verification (1 Dec 2026) showed
-- Supabase's default privileges still leave TRUNCATE, REFERENCES and
-- TRIGGER on anon, authenticated and service_role. Those are not
-- reachable through the API (RLS is enabled with zero policies, and
-- PostgREST exposes no TRUNCATE / REFERENCES / TRIGGER operation),
-- but they are untidy, so revoke them here. After this migration:
-- service_role holds INSERT only, anon/authenticated hold nothing.
--
-- NOTE: postgres (the table owner) always retains all privileges;
-- that is inherent to ownership, not a leak, and cannot be revoked.

revoke truncate, references, trigger on public.ai_provider_usage from anon, authenticated, service_role;
