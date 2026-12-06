-- ============================================================
-- MIGRATION 011: Daily Post-Quiz End Popup Message (Admin Controlled)
-- Run in Supabase SQL Editor
-- ============================================================

CREATE TABLE IF NOT EXISTS public.quiz_end_popups (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_date date NOT NULL UNIQUE,
  title       text NOT NULL DEFAULT 'Reminder',
  message     text NOT NULL DEFAULT '',
  link_url    text NOT NULL DEFAULT '',
  link_label  text NOT NULL DEFAULT '',
  is_active   boolean NOT NULL DEFAULT true,
  updated_by  uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_quiz_end_popups_target_date
  ON public.quiz_end_popups(target_date);

ALTER TABLE public.quiz_end_popups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "quiz_end_popups_auth_read" ON public.quiz_end_popups;
CREATE POLICY "quiz_end_popups_auth_read"
  ON public.quiz_end_popups
  FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "quiz_end_popups_admin_insert" ON public.quiz_end_popups;
CREATE POLICY "quiz_end_popups_admin_insert"
  ON public.quiz_end_popups
  FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid()
        AND (role = 'admin' OR email = 'support@skillflowlearn.com')
    )
    OR (auth.jwt() ->> 'email') = 'support@skillflowlearn.com'
  );

DROP POLICY IF EXISTS "quiz_end_popups_admin_update" ON public.quiz_end_popups;
CREATE POLICY "quiz_end_popups_admin_update"
  ON public.quiz_end_popups
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid()
        AND (role = 'admin' OR email = 'support@skillflowlearn.com')
    )
    OR (auth.jwt() ->> 'email') = 'support@skillflowlearn.com'
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid()
        AND (role = 'admin' OR email = 'support@skillflowlearn.com')
    )
    OR (auth.jwt() ->> 'email') = 'support@skillflowlearn.com'
  );

DROP POLICY IF EXISTS "quiz_end_popups_admin_delete" ON public.quiz_end_popups;
CREATE POLICY "quiz_end_popups_admin_delete"
  ON public.quiz_end_popups
  FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid()
        AND (role = 'admin' OR email = 'support@skillflowlearn.com')
    )
    OR (auth.jwt() ->> 'email') = 'support@skillflowlearn.com'
  );

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.quiz_end_popups;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
