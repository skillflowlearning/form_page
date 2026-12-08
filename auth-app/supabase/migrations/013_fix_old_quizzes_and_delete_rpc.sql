-- ============================================================
-- MIGRATION 013: Fix Old Quizzes' scheduled_date + Reliable DB Delete RPC
-- Run in Supabase SQL Editor
-- ============================================================

-- 1. Restore real IST creation date on old quizzes that were defaulted to today by migration 012
UPDATE public.quizzes
SET scheduled_date = (created_at AT TIME ZONE 'Asia/Kolkata')::date
WHERE (created_at AT TIME ZONE 'Asia/Kolkata')::date < (now() AT TIME ZONE 'Asia/Kolkata')::date
  AND scheduled_date = (now() AT TIME ZONE 'Asia/Kolkata')::date;

-- 2. Reliable Admin-only RPC to delete one or more quizzes (+ questions + attempts) from Supabase
CREATE OR REPLACE FUNCTION public.admin_delete_quizzes(p_quiz_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_is_admin boolean;
  v_deleted_count integer := 0;
BEGIN
  SELECT (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = v_user_id
        AND (role = 'admin' OR email = 'support@skillflowlearn.com')
    )
    OR (auth.jwt() ->> 'email') = 'support@skillflowlearn.com'
  ) INTO v_is_admin;

  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;

  IF p_quiz_ids IS NULL OR array_length(p_quiz_ids, 1) IS NULL THEN
    RETURN jsonb_build_object('success', true, 'deleted_count', 0);
  END IF;

  DELETE FROM public.attempts WHERE quiz_id = ANY(p_quiz_ids);
  DELETE FROM public.questions WHERE quiz_id = ANY(p_quiz_ids);

  WITH del AS (
    DELETE FROM public.quizzes
    WHERE id = ANY(p_quiz_ids)
    RETURNING id
  )
  SELECT COUNT(*)::integer INTO v_deleted_count FROM del;

  RETURN jsonb_build_object(
    'success', true,
    'deleted_count', v_deleted_count
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_delete_quizzes(uuid[]) TO authenticated;
