-- ============================================================
-- MIGRATION 016: Admin-Only Top 3 Week Winners (1-Week Carryover)
--   - Admin-only RPC: get_admin_weekly_winners()
--   - Shows current week's Top 3 winners (name, email, id, score, rank)
--     once any student attempt or bonus score exists in the current week.
--   - Otherwise keeps the previous week's Top 3 winners visible for up to
--     1 week (7 days) until a new game/attempt starts in the new week.
-- Run in Supabase SQL Editor
-- ============================================================

CREATE OR REPLACE FUNCTION public.get_admin_weekly_winners()
RETURNS TABLE(
  student_id uuid,
  name text,
  email text,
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
BEGIN
  SELECT (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = v_user_id
        AND (profiles.role = 'admin' OR profiles.email = 'support@skillflowlearn.com')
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
    SELECT (
      EXISTS (
        SELECT 1
        FROM public.attempts a
        JOIN public.profiles p ON p.id = a.student_id
        CROSS JOIN bounds b
        WHERE p.role = 'student'
          AND a.created_at >= b.curr_start
      )
      OR EXISTS (
        SELECT 1
        FROM public.bonus_points bp
        JOIN public.profiles p ON p.id = bp.student_id
        CROSS JOIN bounds b
        WHERE p.role = 'student'
          AND bp.created_at >= b.curr_start
          AND bp.points > 0
      )
    ) AS has_curr
  ),
  target_window AS (
    SELECT
      CASE WHEN ca.has_curr THEN b.curr_start ELSE b.prev_start END AS win_start,
      CASE WHEN ca.has_curr THEN now() + interval '1 second' ELSE b.curr_start END AS win_end,
      (NOT ca.has_curr) AS is_prev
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
    (COALESCE(att.pts, 0) + COALESCE(bon.pts, 0))::bigint AS weekly_score,
    RANK() OVER (ORDER BY (COALESCE(att.pts, 0) + COALESCE(bon.pts, 0)) DESC) AS rank,
    tw.is_prev AS is_previous_week
  FROM public.profiles p
  CROSS JOIN target_window tw
  LEFT JOIN attempt_scores att ON att.student_id = p.id
  LEFT JOIN bonus_scores bon ON bon.student_id = p.id
  WHERE p.role = 'student'
    AND (COALESCE(att.attempt_count, 0) > 0 OR COALESCE(bon.pts, 0) > 0)
  ORDER BY (COALESCE(att.pts, 0) + COALESCE(bon.pts, 0)) DESC, p.created_at ASC
  LIMIT 3;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_admin_weekly_winners() TO authenticated;
