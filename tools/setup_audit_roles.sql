-- Run once as database administrator AFTER V13, with search_path set to the
-- dedicated BlueMoon schema. These group roles do not carry login credentials.
-- Grant each to a separate login. Run future migrations as the owner role.
DO $$
DECLARE
    target NAME := current_schema();
    runtime NAME := COALESCE(current_setting('audit.runtime_role', true), 'bluemoon_app');
    migrator NAME := COALESCE(current_setting('audit.migrator_role', true), 'bluemoon_migrator');
    relation NAME;
    routine TEXT;
BEGIN
    IF target IS NULL OR NOT EXISTS (
        SELECT 1 FROM pg_trigger t
        JOIN pg_class c ON c.oid = t.tgrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = target AND c.relname = 'audit_log' AND t.tgname = 'audit_append_only'
    ) THEN
        RAISE EXCEPTION 'Run V13 in the target schema before configuring audit roles';
    END IF;

    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = runtime) THEN
        EXECUTE format('CREATE ROLE %I NOLOGIN', runtime);
    END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = migrator) THEN
        EXECUTE format('CREATE ROLE %I NOLOGIN', migrator);
    END IF;
    IF pg_has_role(runtime, migrator, 'MEMBER') OR EXISTS (
        SELECT FROM pg_roles WHERE rolname IN (runtime, migrator)
          AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
    ) THEN
        RAISE EXCEPTION 'Use separate, unprivileged runtime and migration roles';
    END IF;

    EXECUTE format('REVOKE CREATE ON SCHEMA %I FROM PUBLIC, %I', target, runtime);
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO %I', target, runtime);
    EXECUTE format('GRANT USAGE, CREATE ON SCHEMA %I TO %I', target, migrator);

    -- A restore with --no-privileges loses the revocations from V13.
    EXECUTE format('REVOKE ALL ON %I.audit_log FROM PUBLIC', target);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %I.fn_write_audit_log() FROM PUBLIC', target);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %I.fn_redact_audit_data(jsonb) FROM PUBLIC', target);

    -- Include audited tables, notice storage and BlueMoon infrastructure.
    FOR relation IN
        SELECT c.relname FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = target AND c.relkind = 'r'
          AND (c.relname IN ('access_session','login_attempt','command_result','business_lock',
                             'ticket_attachment_content','audit_log','flyway_schema_history','notice','notice_recipient')
               OR EXISTS (SELECT FROM pg_trigger WHERE tgrelid = c.oid AND tgname = 'audit_row'))
    LOOP
        EXECUTE format('ALTER TABLE %I.%I OWNER TO %I', target, relation, migrator);
        EXECUTE format('REVOKE ALL ON %I.%I FROM %I', target, relation, runtime);
        IF relation IN ('audit_log', 'flyway_schema_history') THEN
            -- Allow pg_dump with the runtime login, without permitting migration writes.
            EXECUTE format('GRANT SELECT ON %I.%I TO %I', target, relation, runtime);
        ELSE
            EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I.%I TO %I', target, relation, runtime);
        END IF;
    END LOOP;

    FOREACH routine IN ARRAY ARRAY['fn_write_audit_log()', 'fn_redact_audit_data(jsonb)', 'fn_protect_audit_log()']
    LOOP
        EXECUTE format('ALTER FUNCTION %I.%s OWNER TO %I', target, routine, migrator);
    END LOOP;

    IF has_schema_privilege(runtime, target, 'CREATE')
       OR has_table_privilege(runtime, format('%I.audit_log', target), 'INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER')
       OR has_function_privilege(runtime, format('%I.fn_write_audit_log()', target), 'EXECUTE') THEN
        RAISE EXCEPTION 'Runtime role still has unsafe inherited privileges';
    END IF;
END;
$$;
