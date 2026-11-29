ALTER TABLE public.accounts ADD COLUMN viewer_password_hash_v2 text;
COMMENT ON COLUMN public.accounts.viewer_password_hash_v2 IS 'Account-scoped PBKDF2 verifier for Viewer passwords; accessed only by server operations.';
COMMENT ON COLUMN public.accounts.viewer_password_hash IS 'DEPRECATED: retained only to verify migrated Viewer credentials until an Owner replaces them.';