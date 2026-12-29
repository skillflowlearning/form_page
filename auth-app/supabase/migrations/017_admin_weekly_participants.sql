-- ============================================================
-- MIGRATION 017: Admin-Only Latest 3 Quizzes Participants & Dense Rank
--   - Admin-only RPC: get_admin_latest_quiz_participants()
--   - Uses DENSE_RANK() so tied scores share a rank and the next lower
--     score gets the immediate next rank (1, 1, 1 -> 2 -> 3, no skips).
--   - Aggregates only the latest 3 quizzes that have student attempts.
--   - Resets winners to empty when a newer quiz is currently live
--     (is_active = true AND scheduled_date <= today IST) and has 0 attempts yet;
--     until a new quiz goes live, previous winners stay visible.
-- Run in Supabase SQL Editor
-- ============================================================

CREATE OR REPLACE FUNCTION public.get_admin_latest_quiz_participants()
RETURNS TABLE(
  student_id uuid,
  name text,
  email text,
  quizzes_attempted bigint,
  quiz_score bigint,
  bonus_score bigint,
  weekly_score bigint,
  rank bigint,
  quiz_count integer,
  quiz_titles text[],
  is_reset_waiting boolean,
  active_live_quiz_title text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_is_admin boolean := false;
  v_today_ist date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_live_quiz record;
  v_latest_attempted record;
  v_live_attempts bigint := 0;
  v_quiz_ids uuid[] := ARRAY[]::uuid[];
  v_quiz_titles text[] := ARRAY[]::text[];
  v_min_quiz_created timestamptz;
BEGIN
  SELECT (
    EXISTS (
      SELECT 1 FROM public.profiles p_chk
      WHERE p_chk.id = v_user_id
        AND (p_chk.role = 'admin' OR p_chk.email = 'support@skillflowlearn.com')
    )
    OR (auth.jwt() ->> 'email') = 'support@skillflowlearn.com'
  ) INTO v_is_admin;

  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;

  -- Newest quiz currently live for students (is_active = true and scheduled_date <= today IST)
  SELECT q.id, q.title, q.scheduled_date, q.created_at
  INTO v_live_quiz
  FROM public.quizzes q
  WHERE q.is_active = true
    AND COALESCE(q.scheduled_date, (q.created_at AT TIME ZONE 'Asia/Kolkata')::date) <= v_today_ist
  ORDER BY COALESCE(q.scheduled_date, (q.created_at AT TIME ZONE 'Asia/Kolkata')::date) DESC, q.created_at DESC
  LIMIT 1;

  -- Newest quiz that already has at least 1 student attempt
  SELECT q.id, q.title, q.scheduled_date, q.created_at
  INTO v_latest_attempted
  FROM public.quizzes q
  WHERE EXISTS (
    SELECT 1
    FROM public.attempts a
    JOIN public.profiles p ON p.id = a.student_id
    WHERE a.quiz_id = q.id AND p.role = 'student'
  )
  ORDER BY COALESCE(q.scheduled_date, (q.created_at AT TIME ZONE 'Asia/Kolkata')::date) DESC, q.created_at DESC
  LIMIT 1;

  -- If a newer live quiz is active with 0 attempts yet, reset winners
  IF v_live_quiz.id IS NOT NULL THEN
    SELECT COUNT(*)::bigint
    INTO v_live_attempts
    FROM public.attempts a
    JOIN public.profiles p ON p.id = a.student_id
    WHERE a.quiz_id = v_live_quiz.id AND p.role = 'student';

    IF v_live_attempts = 0 AND (
      v_latest_attempted.id IS NULL
      OR (
        COALESCE(v_live_quiz.scheduled_date, (v_live_quiz.created_at AT TIME ZONE 'Asia/Kolkata')::date),
        v_live_quiz.created_at
      ) > (
        COALESCE(v_latest_attempted.scheduled_date, (v_latest_attempted.created_at AT TIME ZONE 'Asia/Kolkata')::date),
        v_latest_attempted.created_at
      )
    ) THEN
      RETURN QUERY
      SELECT
        NULL::uuid,
        ''::text,
        ''::text,
        0::bigint,
        0::bigint,
        0::bigint,
        0::bigint,
        0::bigint,
        0::integer,
        ARRAY[]::text[],
        true,
        COALESCE(v_live_quiz.title, 'New Quiz')::text
      WHERE false;
      RETURN;
    END IF;
  END IF;

  -- Pick latest 3 quizzes that have student attempts
  WITH latest_3 AS (
    SELECT q.id, q.title, q.created_at
    FROM public.quizzes q
    WHERE EXISTS (
      SELECT 1
      FROM public.attempts a
      JOIN public.profiles p ON p.id = a.student_id
      WHERE a.quiz_id = q.id AND p.role = 'student'
    )
    ORDER BY COALESCE(q.scheduled_date, (q.created_at AT TIME ZONE 'Asia/Kolkata')::date) DESC, q.created_at DESC
    LIMIT 3
  )
  SELECT
    COALESCE(ARRAY_AGG(l.id), ARRAY[]::uuid[]),
    COALESCE(ARRAY_AGG(l.title), ARRAY[]::text[]),
    MIN(l.created_at)
  INTO v_quiz_ids, v_quiz_titles, v_min_quiz_created
  FROM latest_3 l;

  IF COALESCE(array_length(v_quiz_ids, 1), 0) = 0 THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH attempt_scores AS (
    SELECT
      a.student_id,
      COUNT(*)::bigint AS attempt_count,
      COALESCE(SUM(a.score), 0)::bigint AS pts
    FROM public.attempts a
    WHERE a.quiz_id = ANY(v_quiz_ids)
    GROUP BY a.student_id
  ),
  bonus_scores AS (
    SELECT
      bp.student_id,
      COALESCE(SUM(bp.points), 0)::bigint AS pts
    FROM public.bonus_points bp
    WHERE bp.created_at >= v_min_quiz_created
    GROUP BY bp.student_id
  )
  SELECT
    p.id AS student_id,
    COALESCE(NULLIF(TRIM(p.name), ''), split_part(p.email, '@', 1), 'Student') AS name,
    COALESCE(p.email, '') AS email,
    att.attempt_count::bigint AS quizzes_attempted,
    att.pts::bigint AS quiz_score,
    COALESCE(bon.pts, 0)::bigint AS bonus_score,
    (att.pts + COALESCE(bon.pts, 0))::bigint AS weekly_score,
    DENSE_RANK() OVER (ORDER BY (att.pts + COALESCE(bon.pts, 0)) DESC) AS rank,
    array_length(v_quiz_ids, 1)::integer AS quiz_count,
    v_quiz_titles AS quiz_titles,
    false AS is_reset_waiting,
    ''::text AS active_live_quiz_title
  FROM public.profiles p
  JOIN attempt_scores att ON att.student_id = p.id
  LEFT JOIN bonus_scores bon ON bon.student_id = p.id
  WHERE p.role = 'student'
    AND att.attempt_count > 0
  ORDER BY
    (att.pts + COALESCE(bon.pts, 0)) DESC,
    att.attempt_count DESC,
    p.created_at ASC;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_admin_latest_quiz_participants() TO authenticated;
