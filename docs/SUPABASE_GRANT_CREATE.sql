-- Run once in the DYAR Supabase SQL editor as the postgres role.
-- dyar_api can DML existing tables but cannot CREATE in schema public.
-- This grant is additive and does not drop data.
-- After it succeeds, run: npm run migrate --prefix server

GRANT USAGE, CREATE ON SCHEMA public TO dyar_api;
