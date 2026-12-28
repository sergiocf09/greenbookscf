DO $mig$
DECLARE
  v_def text;
  v_old constant text := 'IF v_hole <= 9 THEN';
  v_new constant text := 'IF (v_hole <= 9) = (COALESCE((v_snapshot->>''startingHole'')::int, 1) <> 10) THEN -- front = first nine played';
BEGIN
  v_def := pg_get_functiondef('public.rebuild_sliding_history_from_snapshot(uuid)'::regprocedure);
  IF position(v_old in v_def) = 0 THEN
    RAISE EXCEPTION 'rebuild_sliding_history_from_snapshot: expected segment check not found';
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
END
$mig$;