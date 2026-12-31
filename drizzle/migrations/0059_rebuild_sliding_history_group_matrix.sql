DO $mig$
DECLARE
  v_def text;
  v_gate constant text := 'IF NOT v_pressures_enabled THEN';
  v_pair constant text := '-- Get scores for each player';
BEGIN
  v_def := pg_get_functiondef('public.rebuild_sliding_history_from_snapshot(uuid)'::regprocedure);
  IF position(v_gate in v_def) = 0 OR position(v_pair in v_def) = 0 THEN
    RAISE EXCEPTION 'rebuild_sliding_history_from_snapshot: expected code not found';
  END IF;
  v_def := replace(v_def, v_gate,
    'IF NOT v_pressures_enabled AND NOT jsonb_path_exists(v_bet_config, ''$.groupBetOverrides.*.pressures.enabled ? (@ == true)'') THEN');
  v_def := replace(v_def, v_pair,
    '-- Same-group pairs follow their own group''s bet matrix; any other pair follows the round''s
      IF NOT COALESCE((
        SELECT CASE WHEN count(p->>''groupId'') = 2 AND count(DISTINCT p->>''groupId'') = 1
          THEN (v_bet_config->''groupBetOverrides''->min(p->>''groupId'')->''pressures''->>''enabled'')::boolean END
        FROM jsonb_array_elements(v_players) p
        WHERE p->>''id'' IN (v_player_a_id, v_player_b_id)
      ), v_pressures_enabled) THEN
        CONTINUE;
      END IF;

      ' || v_pair);
  EXECUTE v_def;
END
$mig$;