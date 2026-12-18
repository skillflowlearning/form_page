-- ============================================================
-- MIGRATION 015: Enforce Single Reaction Per User Per Message
-- Supabase SQL Editor mein run karo
-- ============================================================

-- 1. Remove older duplicate reactions so each (message_id, user_id) keeps only its latest reaction
DELETE FROM public.community_reactions a
USING public.community_reactions b
WHERE a.message_id = b.message_id
  AND a.user_id = b.user_id
  AND (
    a.created_at < b.created_at
    OR (a.created_at = b.created_at AND a.id < b.id)
  );

-- 2. Drop the old 3-column unique constraint (message_id, user_id, emoji)
ALTER TABLE public.community_reactions
  DROP CONSTRAINT IF EXISTS community_reactions_message_id_user_id_emoji_key;

DO $$
DECLARE
  v_constraint_name text;
BEGIN
  FOR v_constraint_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.community_reactions'::regclass
      AND contype = 'u'
      AND array_length(conkey, 1) = 3
  LOOP
    EXECUTE format('ALTER TABLE public.community_reactions DROP CONSTRAINT IF EXISTS %I', v_constraint_name);
  END LOOP;
END $$;

-- 3. Enforce at most 1 reaction per user per message regardless of emoji
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.community_reactions'::regclass
      AND contype = 'u'
      AND conname = 'community_reactions_message_id_user_id_key'
  ) THEN
    ALTER TABLE public.community_reactions
      ADD CONSTRAINT community_reactions_message_id_user_id_key UNIQUE (message_id, user_id);
  END IF;
END $$;

-- 4. Allow users to update their own reaction row when switching emojis
DROP POLICY IF EXISTS "community_reactions_self_update" ON public.community_reactions;
CREATE POLICY "community_reactions_self_update"
  ON public.community_reactions
  FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 5. Atomic RPC to set/switch/remove a user's single reaction on a message
CREATE OR REPLACE FUNCTION public.toggle_community_reaction(
  p_message_id uuid,
  p_emoji text,
  p_remove boolean DEFAULT false
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_remove THEN
    DELETE FROM public.community_reactions
    WHERE message_id = p_message_id
      AND user_id = v_user_id;
    RETURN 'removed';
  END IF;

  INSERT INTO public.community_reactions (message_id, user_id, emoji)
  VALUES (p_message_id, v_user_id, p_emoji)
  ON CONFLICT (message_id, user_id)
  DO UPDATE SET
    emoji = EXCLUDED.emoji,
    created_at = now();

  RETURN 'set';
END;
$$;

GRANT EXECUTE ON FUNCTION public.toggle_community_reaction(uuid, text, boolean) TO authenticated;
