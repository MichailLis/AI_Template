BEGIN;

-- Only fixed projections may resolve a route before a workspace is selected.
-- This non-login role has no write access to workspace data or access to answers.
CREATE ROLE saas_lookup NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO saas_lookup;
GRANT SELECT (id, email, password, role, "emailVerifiedAt", "deactivatedAt", "sessionsRevokedAt")
    ON public.users TO saas_lookup;
GRANT SELECT, INSERT, DELETE, UPDATE ("lastUsedAt") ON public.auth_sessions TO saas_lookup;
GRANT USAGE ON SEQUENCE public.auth_sessions_id_seq TO saas_lookup;
GRANT SELECT (id, slug, name, status) ON public.tenants TO saas_lookup;
GRANT SELECT ("tenantId","userId",role,"revokedAt") ON public.memberships TO saas_lookup;
GRANT SELECT ("tenantId","tokenHash") ON public.invitations TO saas_lookup;
GRANT SELECT ("tenantId","shortCode") ON public.test_public_links TO saas_lookup;
CREATE POLICY route_lookup ON public.tenants FOR SELECT TO saas_lookup USING (true);
CREATE POLICY route_lookup ON public.memberships FOR SELECT TO saas_lookup USING (true);
CREATE POLICY route_lookup ON public.invitations FOR SELECT TO saas_lookup USING (true);
CREATE POLICY route_lookup ON public.test_public_links FOR SELECT TO saas_lookup USING (true);

CREATE FUNCTION public.api_login(address text) RETURNS TABLE(id integer, verifier text)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT u.id, u.password FROM public.users u
    WHERE u.email OPERATOR(public.=) address::public.citext
        AND u."emailVerifiedAt" IS NOT NULL AND u."deactivatedAt" IS NULL;
$$;

CREATE FUNCTION public.api_start(account integer, verifier text, token_hash text) RETURNS integer
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    INSERT INTO public.auth_sessions ("userId", "hashedRefreshToken")
    SELECT u.id, token_hash FROM public.users u
    WHERE u.id = account AND u.password = verifier AND u."emailVerifiedAt" IS NOT NULL
        AND u."deactivatedAt" IS NULL RETURNING id;
$$;

CREATE FUNCTION public.api_session(token_hash text) RETURNS TABLE(id integer, admin boolean)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT u.id, u.role = 'ADMIN' FROM public.auth_sessions s
    JOIN public.users u ON u.id = s."userId"
    WHERE s."hashedRefreshToken" = token_hash AND s."createdAt" > now() - interval '8 hours'
        AND u."deactivatedAt" IS NULL AND u."emailVerifiedAt" IS NOT NULL
        AND (u."sessionsRevokedAt" IS NULL OR s."createdAt" > u."sessionsRevokedAt")
    FOR SHARE OF s;
$$;

CREATE FUNCTION public.api_logout(token_hash text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    DELETE FROM public.auth_sessions WHERE "hashedRefreshToken" = token_hash;
$$;

CREATE FUNCTION public.api_workspaces(account integer, platform boolean)
RETURNS TABLE(id integer, slug text, name text, role text, status text)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT t.id, t.slug, t.name, m.role::text, t.status::text
    FROM public.tenants t LEFT JOIN public.memberships m
      ON t.id = m."tenantId" AND m."userId" = account AND m."revokedAt" IS NULL
    WHERE (NOT platform AND m."userId" IS NOT NULL AND t.status = 'ACTIVE')
       OR (platform AND EXISTS (SELECT FROM public.users u WHERE u.id=account AND u.role='ADMIN'))
    ORDER BY t.name, t.id;
$$;

CREATE FUNCTION public.api_invitation(token_hash text) RETURNS TABLE(id integer, slug text)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT t.id,t.slug FROM public.invitations i JOIN public.tenants t ON t.id=i."tenantId"
    WHERE i."tokenHash"=token_hash;
$$;

CREATE FUNCTION public.api_link(code text) RETURNS integer
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT l."tenantId" FROM public.test_public_links l JOIN public.tenants t ON t.id=l."tenantId"
    WHERE l."shortCode"=code AND t.status='ACTIVE';
$$;

GRANT SELECT (name) ON public.users TO saas_membership;
CREATE FUNCTION public.api_contacts() RETURNS TABLE(id integer,name text,email text)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT m.id, coalesce(u.name, u.email::text), u.email::text
    FROM public.memberships m JOIN public.users u ON u.id=m."userId"
    WHERE m."revokedAt" IS NULL AND EXISTS (
        SELECT FROM public.memberships a WHERE a."userId"=NULLIF(current_setting('app.user_id',true),'')::integer
          AND a."revokedAt" IS NULL AND (a.role='ADMIN' OR a.id=m.id)
    );
$$;

ALTER FUNCTION public.api_contacts() OWNER TO saas_membership;
REVOKE ALL ON FUNCTION public.api_contacts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.api_contacts() TO saas_app;
DO $privileges$
DECLARE command regprocedure;
BEGIN
    FOREACH command IN ARRAY ARRAY[
        'public.api_login(text)'::regprocedure, 'public.api_start(integer,text,text)'::regprocedure,
        'public.api_session(text)'::regprocedure, 'public.api_logout(text)'::regprocedure,
        'public.api_workspaces(integer,boolean)'::regprocedure,
        'public.api_invitation(text)'::regprocedure, 'public.api_link(text)'::regprocedure
    ] LOOP
        EXECUTE format('ALTER FUNCTION %s OWNER TO saas_lookup',command);
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC',command);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO saas_app',command);
    END LOOP;
END
$privileges$;

COMMIT;
