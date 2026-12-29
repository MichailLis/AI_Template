BEGIN;

-- One dedicated PostgreSQL cluster per installation. Do not reuse a pre-existing
-- cluster role with unknown grants. Provision its password separately.
CREATE ROLE saas_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO saas_app;

-- A missing setting is NULL on a fresh connection and may be empty after SET LOCAL.
-- Both cases must deny access. The backend supplies a verified ID for one transaction.
DO $rls$
DECLARE
    relation_name text;
    scope_column text;
BEGIN
    FOREACH relation_name IN ARRAY ARRAY[
        'tenants', 'tenant_settings', 'education_organizations',
        'invitations', 'invitation_permissions', 'invitation_topics', 'invitation_links',
        'memberships', 'membership_permissions', 'topic_assignments', 'link_assignments',
        'test_topics', 'test_topic_versions', 'test_questions', 'test_question_options',
        'test_question_slider_bands', 'test_public_links', 'test_student_attempts',
        'test_student_answers', 'test_student_analyses', 'support_grants',
        'tenant_audit_events', 'jobs', 'tenant_files', 'tenant_subscriptions',
        'usage_operations', 'tenant_ai_usage_events'
    ] LOOP
        scope_column := CASE WHEN relation_name = 'tenants' THEN 'id' ELSE 'tenantId' END;
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', relation_name);
        EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', relation_name);
        EXECUTE format($policy$
            CREATE POLICY tenant_scope ON public.%I FOR ALL TO saas_app
                USING (%I = NULLIF(current_setting('app.tenant_id', true), '')::integer)
                WITH CHECK (%I = NULLIF(current_setting('app.tenant_id', true), '')::integer)
        $policy$, relation_name, scope_column, scope_column);
        EXECUTE format('GRANT SELECT ON public.%I TO saas_app', relation_name);
    END LOOP;
END
$rls$;

-- Tenant registry, support grants and subscriptions are managed by the platform.
GRANT INSERT, UPDATE, DELETE ON
    public.tenant_settings, public.education_organizations,
    public.invitations, public.invitation_permissions, public.invitation_topics, public.invitation_links,
    public.memberships, public.membership_permissions, public.topic_assignments, public.link_assignments,
    public.test_topics, public.test_topic_versions, public.test_questions, public.test_question_options,
    public.test_question_slider_bands, public.test_public_links, public.test_student_attempts,
    public.test_student_answers, public.test_student_analyses, public.jobs, public.tenant_files,
    public.usage_operations
TO saas_app;

GRANT INSERT ON public.tenant_audit_events, public.tenant_ai_usage_events TO saas_app;
GRANT USAGE ON SEQUENCE
    public.invitations_id_seq, public.memberships_id_seq, public.test_topics_id_seq,
    public.test_topic_versions_id_seq, public.test_questions_id_seq, public.test_question_options_id_seq,
    public.test_question_slider_bands_id_seq, public.test_public_links_id_seq,
    public.test_student_attempts_id_seq, public.tenant_audit_events_id_seq, public.jobs_id_seq,
    public.tenant_files_id_seq, public.tenant_ai_usage_events_id_seq
TO saas_app;

COMMIT;
