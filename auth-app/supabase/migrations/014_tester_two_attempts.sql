-- ============================================================
-- MIGRATION 014: Allow 3 Attempts for kshitizsinghgkp@gmail.com
--   - Up to 2 test attempts allowed ANYTIME on today's quiz (even outside window)
--   - 1 regular attempt during the daily window just like all other students
--   - All other students remain strictly 1 attempt during daily window
-- Run in Supabase SQL Editor
-- ============================================================

-- 1. Track attempt_mode ('regular' | 'anytime') on public.attempts
ALTER TABLE public.attempts
  ADD COLUMN IF NOT EXISTS attempt_mode text NOT NULL DEFAULT 'regular';

-- 2. Update start_quiz_attempt to grant kshitizsinghgkp@gmail.com 2 anytime + 1 regular attempts
CREATE OR REPLACE FUNCTION public.start_quiz_attempt(p_quiz_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_email text;
  v_is_tester boolean := false;
  v_duration integer;
  v_is_active boolean;
  v_created_at timestamptz;
  v_scheduled_date date;
  v_window_start time;
  v_window_end time;
  v_now_ist timestamp;
  v_quiz_date_ist date;
  v_in_window boolean := false;
  v_today_window_end timestamptz;
  v_duration_end timestamptz;
  v_effective_end timestamptz;
  v_total_attempts integer := 0;
  v_anytime_count integer := 0;
  v_regular_count integer := 0;
  v_selected_mode text := 'regular';
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'Authentication required');
  END IF;

  SELECT COALESCE(
    NULLIF(TRIM(auth.jwt() ->> 'email'), ''),
    (SELECT email FROM public.profiles WHERE id = v_user_id)
  ) INTO v_email;

  v_is_tester := lower(COALESCE(v_email, '')) = 'kshitizsinghgkp@gmail.com';

  SELECT
    COUNT(*)::integer,
    COUNT(*) FILTER (WHERE attempt_mode = 'anytime')::integer,
    COUNT(*) FILTER (WHERE attempt_mode <> 'anytime')::integer
  INTO v_total_attempts, v_anytime_count, v_regular_count
  FROM public.attempts
  WHERE student_id = v_user_id AND quiz_id = p_quiz_id;

  IF NOT v_is_tester AND v_total_attempts >= 1 THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'Quiz already attempted');
  END IF;

  IF v_is_tester AND v_total_attempts >= 3 THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'Quiz already attempted (3/3 attempts used)');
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

  v_in_window := (v_now_ist::time >= v_window_start AND v_now_ist::time < v_window_end);

  IF NOT v_in_window THEN
    IF v_is_tester AND v_anytime_count < 2 THEN
      v_selected_mode := 'anytime';
    ELSIF v_is_tester AND v_anytime_count >= 2 THEN
      RETURN jsonb_build_object(
        'allowed', false,
        'reason', 'Both anytime test attempts used. Your regular attempt opens during daily window (' || to_char(v_window_start, 'HH12:MI PM') || ' - ' || to_char(v_window_end, 'HH12:MI PM') || ' IST).',
        'window_start', v_window_start,
        'window_end', v_window_end,
        'current_ist_time', v_now_ist::time
      );
    ELSE
      RETURN jsonb_build_object(
        'allowed', false,
        'reason', 'Quiz window is closed. Active daily between ' || to_char(v_window_start, 'HH12:MI PM') || ' and ' || to_char(v_window_end, 'HH12:MI PM') || ' IST.',
        'window_start', v_window_start,
        'window_end', v_window_end,
        'current_ist_time', v_now_ist::time
      );
    END IF;
  ELSE
    IF v_is_tester AND v_regular_count >= 1 AND v_anytime_count < 2 THEN
      v_selected_mode := 'anytime';
    ELSE
      v_selected_mode := 'regular';
    END IF;
  END IF;

  v_today_window_end := (v_now_ist::date + v_window_end) AT TIME ZONE 'Asia/Kolkata';
  v_duration_end := now() + make_interval(mins => COALESCE(v_duration, 8));

  IF v_selected_mode = 'anytime' AND NOT v_in_window THEN
    v_effective_end := v_duration_end;
  ELSE
    v_effective_end := LEAST(v_duration_end, v_today_window_end);
  END IF;

  RETURN jsonb_build_object(
    'allowed', true,
    'quiz_id', p_quiz_id,
    'attempt_mode', v_selected_mode,
    'server_now', now(),
    'effective_end_time', v_effective_end,
    'today_window_end', v_today_window_end,
    'remaining_seconds', GREATEST(0, floor(extract(epoch FROM (v_effective_end - now())))::integer)
  );
END;
$$;

-- 3. Update submit_quiz_attempt_delayed to allow up to 3 attempts for kshitizsinghgkp@gmail.com
CREATE OR REPLACE FUNCTION public.submit_quiz_attempt_delayed(
  p_quiz_id uuid,
  p_answers jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_email text;
  v_is_tester boolean := false;
  v_max_attempts integer := 1;
  v_total_attempts integer := 0;
  v_anytime_count integer := 0;
  v_regular_count integer := 0;
  v_attempt_mode text := 'regular';
  v_score integer := 0;
  v_attempt_id uuid;
  v_window_start time;
  v_window_end time;
  v_now_ist timestamp;
  v_in_window boolean := false;
  v_today_window_end timestamptz;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT COALESCE(
    NULLIF(TRIM(auth.jwt() ->> 'email'), ''),
    (SELECT email FROM public.profiles WHERE id = v_user_id)
  ) INTO v_email;

  v_is_tester := lower(COALESCE(v_email, '')) = 'kshitizsinghgkp@gmail.com';
  v_max_attempts := CASE WHEN v_is_tester THEN 3 ELSE 1 END;

  SELECT
    COUNT(*)::integer,
    COUNT(*) FILTER (WHERE attempt_mode = 'anytime')::integer,
    COUNT(*) FILTER (WHERE attempt_mode <> 'anytime')::integer
  INTO v_total_attempts, v_anytime_count, v_regular_count
  FROM public.attempts
  WHERE student_id = v_user_id AND quiz_id = p_quiz_id;

  IF v_total_attempts >= v_max_attempts THEN
    SELECT id INTO v_attempt_id
    FROM public.attempts
    WHERE student_id = v_user_id AND quiz_id = p_quiz_id
    ORDER BY created_at DESC
    LIMIT 1;

    RETURN jsonb_build_object(
      'attempt_id', v_attempt_id,
      'already_submitted', true,
      'message', 'Quiz already submitted.'
    );
  END IF;

  SELECT window_start, window_end INTO v_window_start, v_window_end
  FROM public.quiz_schedule WHERE id = 1;

  v_now_ist := now() AT TIME ZONE 'Asia/Kolkata';
  v_in_window := (v_now_ist::time >= v_window_start AND v_now_ist::time < v_window_end);

  IF v_is_tester THEN
    IF v_in_window THEN
      v_attempt_mode := CASE WHEN v_regular_count < 1 THEN 'regular' ELSE 'anytime' END;
    ELSE
      v_attempt_mode := CASE WHEN v_anytime_count < 2 THEN 'anytime' ELSE 'regular' END;
    END IF;
  ELSE
    v_attempt_mode := 'regular';
  END IF;

  SELECT COUNT(*)::integer
  INTO v_score
  FROM public.questions q
  WHERE q.quiz_id = p_quiz_id
    AND (p_answers ->> q.id::text) IS NOT NULL
    AND (p_answers ->> q.id::text)::integer = q.correct_option;

  INSERT INTO public.attempts (student_id, quiz_id, score, answers, result_revealed, attempt_mode)
  VALUES (v_user_id, p_quiz_id, v_score, COALESCE(p_answers, '{}'::jsonb), false, v_attempt_mode)
  RETURNING id INTO v_attempt_id;

  v_today_window_end := (v_now_ist::date + v_window_end) AT TIME ZONE 'Asia/Kolkata';

  RETURN jsonb_build_object(
    'attempt_id', v_attempt_id,
    'submitted', true,
    'attempt_mode', v_attempt_mode,
    'result_revealed', false,
    'reveal_at', v_today_window_end,
    'message', 'Submitted. Results will be available after ' || to_char(v_window_end, 'HH12:MI PM')
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.start_quiz_attempt(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_quiz_attempt_delayed(uuid, jsonb) TO authenticated;
