-- ============================================================
-- MIGRATION 012: Scheduled Quizzes (Next 3 Days) & Secure Auto-Live
-- Run in Supabase SQL Editor (100% Free — Server-time IST enforced)
-- ============================================================

-- 1. Add scheduled_date (IST calendar date) to public.quizzes safely without overwriting past quizzes
ALTER TABLE public.quizzes
  ADD COLUMN IF NOT EXISTS scheduled_date date;

-- Backfill existing rows with their actual IST creation date before setting NOT NULL DEFAULT
UPDATE public.quizzes
SET scheduled_date = (created_at AT TIME ZONE 'Asia/Kolkata')::date
WHERE scheduled_date IS NULL;

ALTER TABLE public.quizzes
  ALTER COLUMN scheduled_date SET DEFAULT ((now() AT TIME ZONE 'Asia/Kolkata')::date),
  ALTER COLUMN scheduled_date SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_quizzes_scheduled_date
  ON public.quizzes(scheduled_date);

-- 2. Admin RLS policies on quizzes & questions (includes support@skillflowlearn.com safety check)
DROP POLICY IF EXISTS "quizzes_admin_all" ON public.quizzes;
CREATE POLICY "quizzes_admin_all"
  ON public.quizzes
  FOR ALL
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

DROP POLICY IF EXISTS "questions_admin_all" ON public.questions;
CREATE POLICY "questions_admin_all"
  ON public.questions
  FOR ALL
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

-- 3. Student RLS: future scheduled quizzes & questions stay completely hidden until scheduled_date (IST)
DROP POLICY IF EXISTS "quizzes_student_active" ON public.quizzes;
CREATE POLICY "quizzes_student_active"
  ON public.quizzes
  FOR SELECT
  USING (
    is_active = true
    AND COALESCE(scheduled_date, (created_at AT TIME ZONE 'Asia/Kolkata')::date)
        <= (now() AT TIME ZONE 'Asia/Kolkata')::date
  );

DROP POLICY IF EXISTS "questions_student_active" ON public.questions;
CREATE POLICY "questions_student_active"
  ON public.questions
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.quizzes
      WHERE quizzes.id = questions.quiz_id
        AND quizzes.is_active = true
        AND COALESCE(quizzes.scheduled_date, (quizzes.created_at AT TIME ZONE 'Asia/Kolkata')::date)
            <= (now() AT TIME ZONE 'Asia/Kolkata')::date
    )
  );

-- 4. Update start_quiz_attempt to validate against scheduled_date (IST) instead of created_at
CREATE OR REPLACE FUNCTION public.start_quiz_attempt(p_quiz_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_duration integer;
  v_is_active boolean;
  v_created_at timestamptz;
  v_scheduled_date date;
  v_window_start time;
  v_window_end time;
  v_now_ist timestamp;
  v_quiz_date_ist date;
  v_today_window_end timestamptz;
  v_duration_end timestamptz;
  v_effective_end timestamptz;
  v_already_attempted boolean;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'Authentication required');
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.attempts
    WHERE student_id = v_user_id AND quiz_id = p_quiz_id
  ) INTO v_already_attempted;

  IF v_already_attempted THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'Quiz already attempted');
  END IF;

  SELECT duration_minutes, is_active, created_at, scheduled_date
  INTO v_duration, v_is_active, v_created_at, v_scheduled_date
  FROM public.quizzes
  WHERE id = p_quiz_id;

  IF NOT FOUND OR NOT v_is_active THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'Quiz is not active');
  END IF;

  v_now_ist := now() AT TIME ZONE 'Asia/Kolkata';
  v_quiz_date_ist := COALESCE(v_scheduled_date, (v_created_at AT TIME ZONE 'Asia/Kolkata')::date);

  IF v_quiz_date_ist > v_now_ist::date THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'reason', 'This quiz is scheduled for ' || to_char(v_quiz_date_ist, 'DD Mon YYYY') || ' and is not open yet.'
    );
  END IF;

  IF v_quiz_date_ist < v_now_ist::date THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'reason', 'This quiz has expired (only today''s quizzes can be attempted).'
    );
  END IF;

  SELECT window_start, window_end
  INTO v_window_start, v_window_end
  FROM public.quiz_schedule
  WHERE id = 1;

  IF v_now_ist::time < v_window_start OR v_now_ist::time >= v_window_end THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'reason', 'Quiz window is closed. Active daily between ' || to_char(v_window_start, 'HH12:MI PM') || ' and ' || to_char(v_window_end, 'HH12:MI PM') || ' IST.',
      'window_start', v_window_start,
      'window_end', v_window_end,
      'current_ist_time', v_now_ist::time
    );
  END IF;

  v_today_window_end := (v_now_ist::date + v_window_end) AT TIME ZONE 'Asia/Kolkata';
  v_duration_end := now() + make_interval(mins => COALESCE(v_duration, 8));
  v_effective_end := LEAST(v_duration_end, v_today_window_end);

  RETURN jsonb_build_object(
    'allowed', true,
    'quiz_id', p_quiz_id,
    'server_now', now(),
    'effective_end_time', v_effective_end,
    'today_window_end', v_today_window_end,
    'remaining_seconds', GREATEST(0, floor(extract(epoch FROM (v_effective_end - now())))::integer)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.start_quiz_attempt(uuid) TO authenticated;
