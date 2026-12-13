package com.bluemoon.backend.service;

import java.util.Objects;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuditContextService {
    private static final Logger LOG = LoggerFactory.getLogger(AuditContextService.class);
    private final JdbcTemplate jdbc;
    private final boolean postgres;

    public AuditContextService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
        this.postgres = Boolean.TRUE.equals(jdbc.execute((ConnectionCallback<Boolean>) connection ->
            "PostgreSQL".equals(connection.getMetaData().getDatabaseProductName())));
    }

    public boolean usesDatabaseAudit() {
        return postgres;
    }

    public void verifyTriggers() {
        if (!postgres) return;
        var checks = jdbc.queryForMap("""
            SELECT count(*) FILTER (WHERE t.tgname='audit_row' AND t.tgtype=29
                          AND p.proname='fn_write_audit_log') AS writers,
                   count(*) FILTER (WHERE c.relname='audit_log' AND t.tgname='audit_append_only'
                          AND t.tgtype=58 AND p.proname='fn_protect_audit_log') AS guards,
                   has_table_privilege('audit_log', 'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER') AS privileged
            FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_proc p ON p.oid=t.tgfoid
            WHERE c.relnamespace=current_schema()::regnamespace AND p.pronamespace=c.relnamespace
              AND t.tgenabled IN ('O','A')
            """);
        if (!Long.valueOf(38).equals(checks.get("writers")) || !Long.valueOf(1).equals(checks.get("guards"))) {
            throw new IllegalStateException("Thiếu trigger kiểm toán PostgreSQL. Kiểm tra migration V13.");
        }
        if (Boolean.TRUE.equals(checks.get("privileged"))) {
            LOG.warn("Tài khoản ứng dụng có quyền ghi trực tiếp audit_log. Kiểm tra tools/setup_audit_roles.sql.");
        }
    }

    // Transaction-local settings use the same connection as DomainStore, including pooled connections.
    @Transactional(propagation = Propagation.MANDATORY)
    public void setContext(String actorId, String requestId) {
        if (!postgres) return;
        String request = requestId == null || requestId.isBlank() ? UUID.randomUUID().toString() : requestId;
        jdbc.queryForMap("""
            SELECT set_config('app.actor_id', ?, true) AS actor,
                   set_config('app.request_id', ?, true) AS request,
                   set_config('app.audit_reason', '', true) AS reason,
                   set_config('app.audit_target', '', true) AS target
            """, Objects.toString(actorId, ""), request);
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void setSystemContext(String requestId) {
        setContext(null, requestId);
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void setReason(String targetId, String reason) {
        if (!postgres) return;
        jdbc.queryForMap("""
            SELECT set_config('app.audit_reason', ?, true) AS reason,
                   set_config('app.audit_target', ?, true) AS target
            """, AuditReasonSanitizer.sanitize(reason), UUID.fromString(targetId).toString());
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void setActor(String actorId) {
        if (postgres) {
            jdbc.queryForObject("SELECT set_config('app.actor_id', ?, true)", String.class, Objects.toString(actorId, ""));
        }
    }
}
