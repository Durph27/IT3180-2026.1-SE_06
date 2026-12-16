-- PostgreSQL only. Existing HTTP audit rows retain their original format.
ALTER TABLE audit_log ADD COLUMN database_user NAME;

CREATE INDEX audit_log_time ON audit_log (occurred_at DESC, id DESC);
CREATE INDEX audit_log_actor ON audit_log (actor_id, occurred_at DESC);
CREATE INDEX audit_log_entity ON audit_log (entity_type, entity_id, occurred_at DESC);
CREATE INDEX audit_log_request ON audit_log (request_id);

-- Normalize keys for matching independently of the snapshot's display spelling.
CREATE FUNCTION fn_redact_audit_data(data JSONB) RETURNS JSONB
LANGUAGE plpgsql IMMUTABLE STRICT
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    field TEXT;
    normalized TEXT;
    value JSONB;
    result JSONB := '{}'::jsonb;
    hidden CONSTANT JSONB := '"[REDACTED]"'::jsonb;
BEGIN
    IF jsonb_typeof(data) = 'array' THEN
        RETURN (SELECT COALESCE(jsonb_agg("${flyway:defaultSchema}".fn_redact_audit_data(item) ORDER BY pos), '[]')
                FROM jsonb_array_elements(data) WITH ORDINALITY AS elements(item, pos));
    ELSIF jsonb_typeof(data) <> 'object' THEN
        RETURN data;
    END IF;

    FOR field, value IN SELECT * FROM jsonb_each(data) LOOP
        normalized := lower(regexp_replace(field, '[^a-zA-Z0-9]', '', 'g'));
        IF normalized IN ('database64', 'content') THEN
            CONTINUE;
        END IF;
        IF normalized ~ '(password|token|secret|apikey|identityno|cccd|phone|birthdate|reason|address)'
           OR (normalized LIKE '%signature%' AND jsonb_typeof(value) <> 'boolean')
           OR normalized IN ('qrcontent', 'checkouturl', 'idempotencykey', 'comment', 'note',
                             'description', 'title', 'contact', 'purpose', 'filename',
                             'fullname', 'displayname', 'payerdisplayname', 'recordedbydisplayname', 'externalref')
           OR (normalized = 'username' AND btrim(value #>> '{}') ~ '^[0-9]{9,12}$') THEN
            value := hidden;
        ELSIF normalized IN ('details', 'snapshot') AND jsonb_typeof(value) = 'string' THEN
            -- These columns store JSON inside TEXT. Never retain unparseable content.
            BEGIN
                value := (value #>> '{}')::jsonb;
                IF jsonb_typeof(value) NOT IN ('object', 'array') THEN
                    value := hidden;
                END IF;
            EXCEPTION WHEN data_exception THEN
                value := hidden;
            END;
        END IF;

        IF jsonb_typeof(value) IN ('object', 'array') THEN
            value := "${flyway:defaultSchema}".fn_redact_audit_data(value);
        END IF;
        IF strpos(field, '_') > 0 THEN
            field := split_part(field, '_', 1) || replace(initcap(substr(field, strpos(field, '_') + 1)), '_', '');
        END IF;
        result := result || jsonb_build_object(field, value);
    END LOOP;
    RETURN result;
END;
$$;

-- Bind all privileged lookups to the migration schema, including in isolated tests.
CREATE FUNCTION fn_write_audit_log() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    actor UUID := NULLIF(current_setting('app.actor_id', true), '')::uuid;
    request TEXT := NULLIF(current_setting('app.request_id', true), '');
    previous JSONB;
    following JSONB;
    entity UUID;
    reason TEXT := NULLIF(current_setting('app.audit_reason', true), '');
BEGIN
    IF TG_OP = 'UPDATE' AND OLD IS NOT DISTINCT FROM NEW THEN
        RETURN NULL;
    END IF;
    IF request IS NULL THEN
        request := gen_random_uuid()::text;
        PERFORM set_config('app.request_id', request, true);
    END IF;
    IF TG_OP <> 'INSERT' THEN
        previous := to_jsonb(OLD);
    END IF;
    IF TG_OP <> 'DELETE' THEN
        following := to_jsonb(NEW);
    END IF;
    entity := (COALESCE(following, previous) ->> TG_ARGV[1])::uuid;
    following := "${flyway:defaultSchema}".fn_redact_audit_data(following);

    -- The cancellation reason exists only in the request. Do not attach it to
    -- related writes such as the invoice recalculation when voiding a payment.
    IF TG_OP = 'UPDATE' AND reason IS NOT NULL
       AND entity::text = current_setting('app.audit_target', true)
       AND ((TG_TABLE_NAME = 'invoice' AND previous->>'status' IN ('DRAFT','ISSUED')
             AND following->>'status' = 'CANCELLED')
         OR (TG_TABLE_NAME = 'payment' AND previous->>'status' = 'POSTED'
             AND following->>'status' = 'VOIDED')) THEN
        following := following || jsonb_build_object('auditReason', reason);
    END IF;

    INSERT INTO "${flyway:defaultSchema}".audit_log
        (id, actor_id, action, entity_type, entity_id, before_data, after_data,
         occurred_at, request_id, database_user)
    VALUES
        (gen_random_uuid(), actor, TG_OP, TG_ARGV[0], entity,
         "${flyway:defaultSchema}".fn_redact_audit_data(previous)::text,
         following::text,
         clock_timestamp(), request, session_user);
    RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION fn_write_audit_log() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fn_redact_audit_data(JSONB) FROM PUBLIC;

-- Explicitly opt in business tables. Composite links are grouped by parent id.
DO $$
DECLARE
    source RECORD;
BEGIN
    FOR source IN SELECT * FROM (VALUES
        ('app_user', 'AppUser', 'id'),
        ('app_role', 'Role', 'id'),
        ('app_permission', 'Permission', 'id'),
        ('user_role', 'UserRole', 'user_id'),
        ('role_permission', 'RolePermission', 'role_id'),
        ('building', 'Building', 'id'),
        ('apartment', 'Apartment', 'id'),
        ('household', 'Household', 'id'),
        ('household_apartment', 'HouseholdApartment', 'id'),
        ('resident', 'Resident', 'id'),
        ('household_member', 'HouseholdMember', 'id'),
        ('residence_change', 'ResidenceChange', 'id'),
        ('vehicle', 'Vehicle', 'id'),
        ('fee_type', 'FeeType', 'id'),
        ('fee_rate', 'FeeRate', 'id'),
        ('billing_period', 'BillingPeriod', 'id'),
        ('invoice', 'Invoice', 'id'),
        ('invoice_line', 'InvoiceLine', 'id'),
        ('contribution_campaign', 'ContributionCampaign', 'id'),
        ('contribution', 'Contribution', 'id'),
        ('payment_intent', 'PaymentIntent', 'id'),
        ('payment_intent_item', 'PaymentIntentItem', 'id'),
        ('payment_event', 'PaymentEvent', 'id'),
        ('payment', 'Payment', 'id'),
        ('payment_allocation', 'PaymentAllocation', 'id'),
        ('receipt', 'Receipt', 'id'),
        ('maintenance_fund', 'MaintenanceFund', 'id'),
        ('maintenance_round', 'MaintenanceRound', 'id'),
        ('maintenance_allocation', 'MaintenanceAllocation', 'id'),
        ('maintenance_expense', 'MaintenanceExpense', 'id'),
        ('provider', 'Provider', 'id'),
        ('service_subscription', 'ServiceSubscription', 'id'),
        ('utility_bill', 'UtilityBill', 'id'),
        ('reconciliation', 'Reconciliation', 'id'),
        ('reconciliation_item', 'ReconciliationItem', 'id'),
        ('ticket', 'Ticket', 'id'),
        ('ticket_update', 'TicketUpdate', 'id'),
        ('ticket_attachment', 'TicketAttachment', 'id')
    ) AS sources(table_name, model, key_column)
    LOOP
        EXECUTE format(
            'CREATE TRIGGER audit_row AFTER INSERT OR UPDATE OR DELETE ON %I
             FOR EACH ROW EXECUTE FUNCTION fn_write_audit_log(%L, %L)',
            source.table_name, source.model, source.key_column);
    END LOOP;
END;
$$;

CREATE FUNCTION fn_protect_audit_log() RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'Nhật ký kiểm toán chỉ cho phép ghi thêm.' USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_log
    FOR EACH STATEMENT EXECUTE FUNCTION fn_protect_audit_log();

REVOKE ALL ON audit_log FROM PUBLIC;
