BEGIN;

-- No access to parent drafts or disabled publications through the application role.
CREATE VIEW public.api_templates WITH (security_barrier = true) AS
SELECT v.id, v."versionNumber", v.content
FROM public.catalog_template_versions v
JOIN public.catalog_templates t ON t.id = v."templateId"
WHERE t."archivedAt" IS NULL AND v."copyAllowed" AND v."publishedAt" <= now();
GRANT SELECT ON public.api_templates TO saas_app;

COMMIT;
