ALTER TABLE public.wolf_config
  ADD COLUMN IF NOT EXISTS group_id uuid REFERENCES public.round_groups(id) ON DELETE CASCADE;
ALTER TABLE public.wolf_hole_state
  ADD COLUMN IF NOT EXISTS group_id uuid REFERENCES public.round_groups(id) ON DELETE CASCADE;

UPDATE public.wolf_config wc
SET group_id = rg.id
FROM public.round_groups rg
WHERE rg.round_id = wc.round_id
  AND rg.group_number = 1
  AND wc.group_id IS NULL;

UPDATE public.wolf_hole_state whs
SET group_id = rg.id
FROM public.round_groups rg
WHERE rg.round_id = whs.round_id
  AND rg.group_number = 1
  AND whs.group_id IS NULL;

ALTER TABLE public.wolf_config DROP CONSTRAINT IF EXISTS wolf_config_round_id_key;
ALTER TABLE public.wolf_hole_state DROP CONSTRAINT IF EXISTS wolf_hole_state_round_id_hole_number_key;

CREATE UNIQUE INDEX IF NOT EXISTS wolf_config_round_group_unique
  ON public.wolf_config (round_id, group_id);
CREATE UNIQUE INDEX IF NOT EXISTS wolf_hole_state_round_group_hole_unique
  ON public.wolf_hole_state (round_id, group_id, hole_number);
CREATE INDEX IF NOT EXISTS wolf_config_group_id_idx ON public.wolf_config (group_id);
CREATE INDEX IF NOT EXISTS wolf_hole_state_group_id_idx ON public.wolf_hole_state (group_id);

DROP POLICY IF EXISTS "Participants can view wolf config" ON public.wolf_config;
DROP POLICY IF EXISTS "Organizer can insert wolf config" ON public.wolf_config;
DROP POLICY IF EXISTS "Organizer can update wolf config" ON public.wolf_config;
DROP POLICY IF EXISTS "Organizer can delete wolf config" ON public.wolf_config;
DROP POLICY IF EXISTS "Participants can view wolf state" ON public.wolf_hole_state;
DROP POLICY IF EXISTS "Organizer can insert wolf state" ON public.wolf_hole_state;
DROP POLICY IF EXISTS "Organizer can update wolf state" ON public.wolf_hole_state;
DROP POLICY IF EXISTS "Organizer can delete wolf state" ON public.wolf_hole_state;

CREATE POLICY "Participants can view wolf config" ON public.wolf_config
  FOR SELECT TO authenticated
  USING (public.is_round_participant(round_id) OR public.is_round_organizer(round_id));

CREATE POLICY "Organizer can insert wolf config" ON public.wolf_config
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_round_organizer(round_id)
    OR (
      group_id IS NOT NULL
      AND public.is_group_admin(group_id)
      AND EXISTS (
        SELECT 1 FROM public.round_groups rg
        WHERE rg.id = group_id AND rg.round_id = wolf_config.round_id
      )
    )
  );

CREATE POLICY "Organizer can update wolf config" ON public.wolf_config
  FOR UPDATE TO authenticated
  USING (
    public.is_round_organizer(round_id)
    OR (
      group_id IS NOT NULL
      AND public.is_group_admin(group_id)
      AND EXISTS (
        SELECT 1 FROM public.round_groups rg
        WHERE rg.id = group_id AND rg.round_id = wolf_config.round_id
      )
    )
  )
  WITH CHECK (
    public.is_round_organizer(round_id)
    OR (
      group_id IS NOT NULL
      AND public.is_group_admin(group_id)
      AND EXISTS (
        SELECT 1 FROM public.round_groups rg
        WHERE rg.id = group_id AND rg.round_id = wolf_config.round_id
      )
    )
  );

CREATE POLICY "Organizer can delete wolf config" ON public.wolf_config
  FOR DELETE TO authenticated
  USING (
    public.is_round_organizer(round_id)
    OR (
      group_id IS NOT NULL
      AND public.is_group_admin(group_id)
      AND EXISTS (
        SELECT 1 FROM public.round_groups rg
        WHERE rg.id = group_id AND rg.round_id = wolf_config.round_id
      )
    )
  );

CREATE POLICY "Participants can view wolf state" ON public.wolf_hole_state
  FOR SELECT TO authenticated
  USING (public.is_round_participant(round_id) OR public.is_round_organizer(round_id));

CREATE POLICY "Organizer can insert wolf state" ON public.wolf_hole_state
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_round_organizer(round_id)
    OR (
      group_id IS NOT NULL
      AND public.is_group_admin(group_id)
      AND EXISTS (
        SELECT 1 FROM public.round_groups rg
        WHERE rg.id = group_id AND rg.round_id = wolf_hole_state.round_id
      )
    )
  );

CREATE POLICY "Organizer can update wolf state" ON public.wolf_hole_state
  FOR UPDATE TO authenticated
  USING (
    public.is_round_organizer(round_id)
    OR (
      group_id IS NOT NULL
      AND public.is_group_admin(group_id)
      AND EXISTS (
        SELECT 1 FROM public.round_groups rg
        WHERE rg.id = group_id AND rg.round_id = wolf_hole_state.round_id
      )
    )
  )
  WITH CHECK (
    public.is_round_organizer(round_id)
    OR (
      group_id IS NOT NULL
      AND public.is_group_admin(group_id)
      AND EXISTS (
        SELECT 1 FROM public.round_groups rg
        WHERE rg.id = group_id AND rg.round_id = wolf_hole_state.round_id
      )
    )
  );

CREATE POLICY "Organizer can delete wolf state" ON public.wolf_hole_state
  FOR DELETE TO authenticated
  USING (
    public.is_round_organizer(round_id)
    OR (
      group_id IS NOT NULL
      AND public.is_group_admin(group_id)
      AND EXISTS (
        SELECT 1 FROM public.round_groups rg
        WHERE rg.id = group_id AND rg.round_id = wolf_hole_state.round_id
      )
    )
  );

REVOKE ALL ON public.wolf_config FROM anon;
REVOKE ALL ON public.wolf_hole_state FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.wolf_config TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.wolf_hole_state TO authenticated;
GRANT ALL ON public.wolf_config TO service_role;
GRANT ALL ON public.wolf_hole_state TO service_role;

COMMENT ON COLUMN public.wolf_config.group_id IS 'Loba configuration belongs to this playing group; legacy rows are backfilled to Group 1.';
COMMENT ON COLUMN public.wolf_hole_state.group_id IS 'Loba hole decision belongs to this playing group; legacy rows are backfilled to Group 1.';