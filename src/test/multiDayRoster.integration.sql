-- Run against the database using the read query tool. Every row must return pass = true.
-- Read-only checks for migration 0046 (guest identity in tournament rosters).
-- normalize_guest_name is executable only by app roles, so this file checks the catalog;
-- the write paths (duplicate insert differing in case/accents/spaces -> 23505, rename of a
-- guest already in a linked round -> GUEST_RENAME_LOCKED) are exercised with temporary
-- fixtures through the write tool.
SELECT 'unique index exists and is partial on active guests' AS check_name,
       EXISTS (
         SELECT 1 FROM pg_indexes
         WHERE schemaname = 'public'
           AND indexname = 'leaderboard_participants_guest_name_unique'
           AND indexdef ILIKE '%UNIQUE%normalize_guest_name(guest_name)%profile_id IS NULL%is_active%'
       ) AS pass
UNION ALL
SELECT 'rename/HCP guard trigger is attached',
       EXISTS (
         SELECT 1 FROM pg_trigger
         WHERE tgrelid = 'public.leaderboard_participants'::regclass
           AND tgname = 'guard_leaderboard_guest_identity' AND NOT tgisinternal
       )
UNION ALL
SELECT 'guard function is not callable by anon',
       NOT has_function_privilege('anon', 'public.trg_guard_leaderboard_guest_identity()', 'EXECUTE')
UNION ALL
SELECT 'ghost_profile_id column exists',
       EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'leaderboard_participants'
           AND column_name = 'ghost_profile_id'
       );
