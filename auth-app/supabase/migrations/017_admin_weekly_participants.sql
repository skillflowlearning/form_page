-- ============================================================
-- MIGRATION 017: Admin-Only All Weekly Quiz Participants & Points
--   - Admin-only RPC: get_admin_weekly_participants(p_week_mode)
--   - Returns ALL students (no TOP 3 cap) who attempted at least 1 quiz
--     in the selected 1-week window, along with their quiz count and points.
--   - Supported p_week_mode values:
--       'auto' (default): current IST week if any quiz attempts exist this week,
--                         otherwise carries over previous IST week.
--       'current'       : current IST week (Mon 00:00 IST -> now)
--       'last_7_days'   : rolling last 7 days (now - 7 days -> now)
--       'previous'      : previous IST week (last Mon -> this Mon)
-- Run in Supabase SQL Editor
-- ============================================================

CREATE OR REPLACE FUNCTION public.get_admin_weekly_participants(
  p_week_mode text DEFAULT 'auto'
)
RETURNS TABLE(
  student_id uuid,
  name text,
  email text,
  quizzes_attempted bigint,
  quiz_score bigint,
  bonus_score bigint,
  weekly_score bigint,
  rank bigint,
  is_previous_week boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_is_admin boolean := false;
  v_mode text := lower(COALESCE(NULLIF(TRIM(p_week_mode), ''), 'auto'));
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

  RETURN QUERY
  WITH bounds AS (
    SELECT
      (date_trunc('week', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata') AS curr_start,
      (date_trunc('week', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata') - interval '7 days' AS prev_start
  ),
  curr_activity AS (
    SELECT EXISTS (
      SELECT 1
      FROM public.attempts a
      JOIN public.profiles p ON p.id = a.student_id
      CROSS JOIN bounds b
      WHERE p.role = 'student'
        AND a.created_at >= b.curr_start
    ) AS has_curr
  ),
  target_window AS (
    SELECT
      CASE
        WHEN v_mode = 'last_7_days' THEN now() - interval '7 days'
        WHEN v_mode = 'current' THEN b.curr_start
        WHEN v_mode = 'previous' THEN b.prev_start
        WHEN ca.has_curr THEN b.curr_start
        ELSE b.prev_start
      END AS win_start,
      CASE
        WHEN v_mode = 'previous' THEN b.curr_start
        WHEN v_mode = 'auto' AND NOT ca.has_curr THEN b.curr_start
        ELSE now() + interval '1 second'
      END AS win_end,
      (
        v_mode = 'previous'
        OR (v_mode = 'auto' AND NOT ca.has_curr)
      ) AS is_prev
    FROM bounds b, curr_activity ca
  ),
  attempt_scores AS (
    SELECT
      a.student_id,
      COALESCE(SUM(a.score), 0)::bigint AS pts,
      COUNT(*)::bigint AS attempt_count
    FROM public.attempts a, target_window tw
    WHERE a.created_at >= tw.win_start
      AND a.created_at < tw.win_end
    GROUP BY a.student_id
  ),
  bonus_scores AS (
    SELECT
      bp.student_id,
      COALESCE(SUM(bp.points), 0)::bigint AS pts
    FROM public.bonus_points bp, target_window tw
    WHERE bp.created_at >= tw.win_start
      AND bp.created_at < tw.win_end
    GROUP BY bp.student_id
  )
  SELECT
    p.id AS student_id,
    COALESCE(NULLIF(TRIM(p.name), ''), split_part(p.email, '@', 1), 'Student') AS name,
    COALESCE(p.email, '') AS email,
    COALESCE(att.attempt_count, 0)::bigint AS quizzes_attempted,
    COALESCE(att.pts, 0)::bigint AS quiz_score,
    COALESCE(bon.pts, 0)::bigint AS bonus_score,
    (COALESCE(att.pts, 0) + COALESCE(bon.pts, 0))::bigint AS weekly_score,
    RANK() OVER (ORDER BY (COALESCE(att.pts, 0) + COALESCE(bon.pts, 0)) DESC) AS rank,
    tw.is_prev AS is_previous_week
  FROM public.profiles p
  CROSS JOIN target_window tw
  JOIN attempt_scores att ON att.student_id = p.id
  LEFT JOIN bonus_scores bon ON bon.student_id = p.id
  WHERE p.role = 'student'
    AND att.attempt_count > 0
  ORDER BY
    (COALESCE(att.pts, 0) + COALESCE(bon.pts, 0)) DESC,
    att.attempt_count DESC,
    p.created_at ASC;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_admin_weekly_participants(text) TO authenticated;
