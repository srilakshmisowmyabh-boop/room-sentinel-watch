CREATE OR REPLACE FUNCTION public.claim_viewer_session(_session_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_account_id text;
  v_display_name text;
  v_now timestamptz := now();
BEGIN
  IF v_user_id IS NULL OR _session_id IS NULL OR auth.jwt()->>'session_id' IS DISTINCT FROM _session_id::text THEN
    RETURN false;
  END IF;

  SELECT r.account_id INTO v_account_id
  FROM public.user_roles r
  WHERE r.user_id = v_user_id AND r.role = 'viewer'::public.app_role AND r.revoked_at IS NULL
  LIMIT 1;
  IF v_account_id IS NULL THEN RETURN false; END IF;

  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_user_id AND u.email_confirmed_at IS NOT NULL) THEN
    RETURN false;
  END IF;

  PERFORM 1 FROM public.accounts a WHERE a.account_id = v_account_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  SELECT r.account_id INTO v_account_id
  FROM public.user_roles r
  WHERE r.user_id = v_user_id AND r.role = 'viewer'::public.app_role AND r.revoked_at IS NULL
  LIMIT 1;
  IF v_account_id IS NULL THEN RETURN false; END IF;

  PERFORM 1 FROM public.viewer_accounts v
  WHERE v.user_id = v_user_id AND v.account_id = v_account_id AND v.blocked_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  UPDATE public.pending_viewer_logins p
  SET consumed_at = v_now
  WHERE p.user_id = v_user_id AND p.account_id = v_account_id
    AND p.consumed_at IS NULL AND p.expires_at > v_now
  RETURNING p.display_name INTO v_display_name;
  IF NOT FOUND THEN RETURN false; END IF;

  UPDATE public.viewer_accounts v
  SET name = v_display_name,
      first_sign_in_at = coalesce(v.first_sign_in_at, v_now),
      last_sign_in_at = v_now,
      current_session_id = _session_id
  WHERE v.user_id = v_user_id AND v.account_id = v_account_id AND v.blocked_at IS NULL;
  IF NOT FOUND THEN RETURN false; END IF;

  UPDATE public.profiles p SET display_name = v_display_name
  WHERE p.id = v_user_id AND p.account_id = v_account_id;

  PERFORM public.write_activity(
    v_user_id, 'viewer_signin', NULL, jsonb_build_object('account_id', v_account_id), NULL, NULL, 'viewer'
  );
  RETURN true;
END
$function$;
REVOKE ALL ON FUNCTION public.claim_viewer_session(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_viewer_session(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.rotate_viewer_password(_account_id text, _password_hash text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  IF _account_id !~ '^SG-[0-9]{5}$'
    OR array_length(string_to_array(_password_hash, '$'), 1) <> 4
    OR split_part(_password_hash, '$', 1) <> 'pbkdf2-sha256'
    OR split_part(_password_hash, '$', 2) <> '600000'
    OR split_part(_password_hash, '$', 3) !~ '^[a-f0-9]{32}$'
    OR split_part(_password_hash, '$', 4) !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Invalid Viewer password verifier.';
  END IF;

  UPDATE public.accounts SET viewer_password_hash_v2 = _password_hash
  WHERE account_id = _account_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account not found.'; END IF;

  UPDATE public.viewer_accounts SET current_session_id = NULL
  WHERE account_id = _account_id;
  UPDATE public.pending_viewer_logins SET consumed_at = now()
  WHERE account_id = _account_id AND consumed_at IS NULL;
END
$function$;
REVOKE ALL ON FUNCTION public.rotate_viewer_password(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rotate_viewer_password(text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.set_viewer_blocked(_account_id text, _user_id uuid, _blocked boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  IF _account_id !~ '^SG-[0-9]{5}$' OR _user_id IS NULL OR _blocked IS NULL THEN
    RAISE EXCEPTION 'Invalid Viewer access update.';
  END IF;

  PERFORM 1 FROM public.accounts a WHERE a.account_id = _account_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account not found.'; END IF;

  IF _blocked THEN
    UPDATE public.user_roles SET revoked_at = now()
    WHERE user_id = _user_id AND account_id = _account_id AND role = 'viewer'::public.app_role;
    IF NOT FOUND THEN RAISE EXCEPTION 'Viewer not found.'; END IF;
    UPDATE public.viewer_accounts SET blocked_at = now(), current_session_id = NULL
    WHERE user_id = _user_id AND account_id = _account_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Viewer not found.'; END IF;
    UPDATE public.pending_viewer_logins SET consumed_at = now()
    WHERE user_id = _user_id AND account_id = _account_id AND consumed_at IS NULL;
  ELSE
    UPDATE public.viewer_accounts SET blocked_at = NULL, current_session_id = NULL
    WHERE user_id = _user_id AND account_id = _account_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Viewer not found.'; END IF;
    UPDATE public.user_roles SET revoked_at = NULL
    WHERE user_id = _user_id AND account_id = _account_id AND role = 'viewer'::public.app_role;
    IF NOT FOUND THEN RAISE EXCEPTION 'Viewer not found.'; END IF;
  END IF;
END
$function$;
REVOKE ALL ON FUNCTION public.set_viewer_blocked(text, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_viewer_blocked(text, uuid, boolean) TO service_role;