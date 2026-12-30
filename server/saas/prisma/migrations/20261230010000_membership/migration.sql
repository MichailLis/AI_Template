BEGIN;

-- No direct user table access or tenant registry writes for saas_app.
CREATE ROLE saas_membership NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO saas_membership;
GRANT SELECT (id, email, role, "emailVerifiedAt", "deactivatedAt") ON public.users TO saas_membership;
GRANT SELECT, UPDATE (status, "activatedAt", "updatedAt") ON public.tenants TO saas_membership;
GRANT SELECT ON public.memberships, public.invitations TO saas_membership;
ALTER POLICY tenant_scope ON public.tenants TO saas_app, saas_membership;
ALTER POLICY tenant_scope ON public.memberships TO saas_app, saas_membership;
ALTER POLICY tenant_scope ON public.invitations TO saas_app, saas_membership;

-- Serialize membership changes per tenant. Read-only access checks share the lock.
CREATE FUNCTION public.membership_actor(writing boolean)
RETURNS TABLE (status text, email text, platform_admin boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF writing THEN
        PERFORM 1 FROM public.tenants FOR NO KEY UPDATE;
    ELSE
        PERFORM 1 FROM public.tenants FOR SHARE;
    END IF;
    RETURN QUERY
        SELECT t.status::text, u.email::text, u.role = 'ADMIN'
        FROM public.tenants t CROSS JOIN public.users u
        WHERE u.id = NULLIF(current_setting('app.user_id', true), '')::integer
          AND u."emailVerifiedAt" IS NOT NULL AND u."deactivatedAt" IS NULL;
END;
$$;

CREATE FUNCTION public.enabled_member(member_id integer) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT FROM public.memberships m JOIN public.users u ON u.id = m."userId"
        WHERE m.id = member_id AND m."revokedAt" IS NULL
          AND u."emailVerifiedAt" IS NOT NULL AND u."deactivatedAt" IS NULL
    );
$$;

CREATE FUNCTION public.member_at_address(address text) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT FROM public.memberships m JOIN public.users u ON u.id = m."userId"
        WHERE m."revokedAt" IS NULL AND u.email OPERATOR(public.=) address::public.citext
    );
$$;

CREATE FUNCTION public.activate_membership() RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    UPDATE public.tenants t SET status = 'ACTIVE', "activatedAt" = now(), "updatedAt" = now()
    WHERE t.status = 'PENDING' AND EXISTS (
        SELECT FROM public.memberships m
        JOIN public.invitations i ON i."tenantId" = m."tenantId" AND i."acceptedByMembershipId" = m.id
        WHERE m."tenantId" = t.id AND m.role = 'ADMIN' AND m."revokedAt" IS NULL
          AND m."userId" = NULLIF(current_setting('app.user_id', true), '')::integer
          AND i.kind = 'INITIAL_ADMIN' AND i."acceptedAt" IS NOT NULL
    ) RETURNING true;
$$;

ALTER FUNCTION public.membership_actor(boolean) OWNER TO saas_membership;
ALTER FUNCTION public.enabled_member(integer) OWNER TO saas_membership;
ALTER FUNCTION public.member_at_address(text) OWNER TO saas_membership;
ALTER FUNCTION public.activate_membership() OWNER TO saas_membership;
REVOKE ALL ON FUNCTION public.membership_actor(boolean), public.enabled_member(integer),
    public.member_at_address(text), public.activate_membership() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.membership_actor(boolean), public.enabled_member(integer),
    public.member_at_address(text), public.activate_membership() TO saas_app;

COMMIT;
