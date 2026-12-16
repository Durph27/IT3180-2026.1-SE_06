package com.bluemoon.backend;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Exercise the V12 upgrade and database-level guards independently of Spring. */
@EnabledIfEnvironmentVariable(named = "TEST_POSTGRES_URL", matches = ".+")
class PostgresAuditLogTests {
    private static final String SCHEMA = "audit_test_" + UUID.randomUUID().toString().replace("-", "");
    private static final DriverManagerDataSource SOURCE = new DriverManagerDataSource(
        System.getenv("TEST_POSTGRES_URL"), System.getenv().getOrDefault("TEST_POSTGRES_USER", "postgres"),
        System.getenv().getOrDefault("TEST_POSTGRES_PASSWORD", ""));
    private static final UUID ACTOR = UUID.randomUUID();
    private static final UUID SECOND_ACTOR = UUID.randomUUID();
    private static final String ADD_APARTMENT = """
        INSERT INTO apartment (id, building_id, code, floor_no, area_m2, status)
        SELECT gen_random_uuid(), id, ?, 2, 75, 'VACANT' FROM building WHERE code = 'B1'
        """;
    private Connection connection;
    private JdbcTemplate db;

    @BeforeAll
    static void upgradeFromV12() {
        var config = Flyway.configure().dataSource(SOURCE).defaultSchema(SCHEMA)
            .locations("classpath:db/migration", "classpath:db/postgresql");
        config.target("12").load().migrate();
        var setup = new JdbcTemplate(SOURCE);
        setup.update("INSERT INTO " + SCHEMA + ".app_user (id, username, display_name, status, created_at, password_hash) "
            + "VALUES (?, 'first', 'A', 'ACTIVE', now(), 'hash-a'), (?, 'second', 'B', 'ACTIVE', now(), 'hash-b')",
            ACTOR, SECOND_ACTOR);
        setup.execute("INSERT INTO " + SCHEMA + ".audit_log (id, action, entity_type, entity_id, occurred_at, request_id, after_data) "
            + "SELECT gen_random_uuid(), 'POST', 'users', gen_random_uuid(), now(), 'legacy', '{\"result\":{}}' "
            + "FROM generate_series(1, 63)");
        var flyway = config.target("13").load();
        assertThat(flyway.migrate().migrationsExecuted).isOne();
        flyway.validate();
    }

    @AfterAll
    static void removeSchema() {
        new JdbcTemplate(SOURCE).execute("DROP SCHEMA IF EXISTS " + SCHEMA + " CASCADE");
    }

    private static JdbcTemplate session(Connection connection) throws SQLException {
        connection.setSchema(SCHEMA);
        connection.setAutoCommit(false);
        return new JdbcTemplate(new SingleConnectionDataSource(connection, true));
    }

    @BeforeEach
    void begin() throws SQLException {
        connection = SOURCE.getConnection();
        db = session(connection);
    }

    @AfterEach
    void rollback() throws SQLException {
        try (var current = connection) {
            current.rollback();
        }
    }

    private int count(String condition) {
        return db.queryForObject("SELECT count(*) FROM audit_log WHERE " + condition, Integer.class);
    }

    @Test
    void preservesLegacyHistoryWithoutBackfillingSeedRows() {
        assertThat(count("true")).isEqualTo(63);
        assertThat(count("request_id='legacy' AND before_data IS NULL AND after_data='{\"result\":{}}' "
            + "AND action='POST' AND database_user IS NULL")).isEqualTo(63);
    }

    @Test
    void onlyBusinessTablesHaveRowTriggers() {
        var tables = db.queryForList("""
            SELECT c.relname FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
            WHERE c.relnamespace=current_schema()::regnamespace AND t.tgname='audit_row'
              AND t.tgenabled='O' AND t.tgtype=29
            """, String.class);
        var expected = db.queryForList("""
            SELECT tablename FROM pg_tables WHERE schemaname=current_schema()
              AND tablename NOT IN ('flyway_schema_history','access_session','login_attempt',
                  'command_result','business_lock','ticket_attachment_content','audit_log')
            """, String.class);
        assertThat(tables).hasSize(38).containsExactlyInAnyOrderElementsOf(expected);
    }

    @Test
    void insertRecordsOnlyNewState() {
        db.update(ADD_APARTMENT, "TEST");
        assertThat(count("""
            entity_type='Apartment' AND action='INSERT' AND before_data IS NULL
            AND after_data::jsonb->>'code'='TEST' AND after_data::jsonb->>'id'=entity_id::text
            AND occurred_at BETWEEN transaction_timestamp() AND clock_timestamp()
            """)).isOne();
    }

    @Test
    void updateRecordsBothStatesWithTypedCamelCaseFields() {
        db.update(ADD_APARTMENT, "TEST");
        db.update("UPDATE apartment SET area_m2=80 WHERE code='TEST'");
        assertThat(count("""
            action='UPDATE' AND before_data::jsonb->'areaM2'='75'::jsonb
            AND after_data::jsonb->'areaM2'='80'::jsonb
            AND after_data::jsonb->>'buildingId'=before_data::jsonb->>'buildingId'
            """)).isOne();
    }

    @Test
    void deleteRecordsOnlyOldState() {
        db.update(ADD_APARTMENT, "TEST");
        db.update("DELETE FROM apartment WHERE code='TEST'");
        assertThat(count("action='DELETE' AND before_data::jsonb->>'code'='TEST' AND after_data IS NULL")).isOne();
    }

    @Test
    void noChangeDoesNotGenerateAnEvent() {
        db.update("UPDATE building SET name=name");
        assertThat(count("action='UPDATE'")).isZero();
    }

    @Test
    void multiRowWriteHasOneEventPerRowAndOneRequestId() {
        int rows = db.update("UPDATE building SET name=name || ' changed'");
        assertThat(rows).isGreaterThan(1);
        assertThat(count("action='UPDATE'")).isEqualTo(rows);
        assertThat(db.queryForObject("SELECT count(DISTINCT request_id) FROM audit_log WHERE action='UPDATE'",
            Integer.class)).isOne();
    }

    @Test
    void directSqlIdentifiesDatabaseSessionWithoutInventingAnActor() {
        db.update(ADD_APARTMENT, "DIRECT");
        assertThat(count("action='INSERT' AND database_user=session_user AND actor_id IS NULL AND request_id<>''")).isOne();
    }

    @Test
    void compositeKeysUseTheirParentAndKeepBothIds() {
        db.update("INSERT INTO app_role VALUES (gen_random_uuid(), 'ADMIN', 'Admin')");
        db.update("INSERT INTO app_permission VALUES (gen_random_uuid(), 'audit.read', 'Audit')");
        db.update("INSERT INTO user_role SELECT ?, id FROM app_role", ACTOR);
        db.update("INSERT INTO role_permission SELECT r.id, p.id FROM app_role r CROSS JOIN app_permission p");
        assertThat(count("entity_type='UserRole' AND after_data::jsonb->>'userId'=entity_id::text "
            + "AND after_data::jsonb->>'roleId' IS NOT NULL")).isOne();
        assertThat(count("entity_type='RolePermission' AND after_data::jsonb->>'roleId'=entity_id::text "
            + "AND after_data::jsonb->>'permissionId' IS NOT NULL")).isOne();
    }

    @ParameterizedTest
    @ValueSource(strings = {"UPDATE audit_log SET action='changed'", "DELETE FROM audit_log", "TRUNCATE audit_log"})
    void appendOnlyGuardEvenForOwner(String command) throws SQLException {
        try (var statement = connection.createStatement()) {
            assertThatThrownBy(() -> statement.execute(command)).isInstanceOfSatisfying(SQLException.class, error -> {
                assertThat(error.getSQLState()).isEqualTo("42501");
                assertThat(error.getMessage()).contains("Nhật ký kiểm toán");
            });
        }
    }

    @Test
    void runtimeCanWriteBusinessRowsButCannotForgeOrChangeHistory() throws Exception {
        // Role and ownership changes live only inside this test's rolled-back transaction.
        String runtime = SCHEMA + "_app";
        db.execute("SET LOCAL audit.runtime_role = '" + runtime + "'");
        db.execute("SET LOCAL audit.migrator_role = '" + SCHEMA + "_owner'");
        String setup = Files.readString(Path.of("..", "tools", "setup_audit_roles.sql"));
        // pg_restore --no-privileges gives functions their default PUBLIC execution grant.
        db.execute("GRANT EXECUTE ON FUNCTION fn_write_audit_log() TO PUBLIC");
        db.execute(setup);
        db.execute(setup);
        db.execute("SET LOCAL ROLE " + runtime);
        assertThat(db.queryForObject("SELECT count(*) FROM flyway_schema_history", Integer.class)).isPositive();
        db.update(ADD_APARTMENT, "RUNTIME");
        assertThat(count("entity_type='Apartment' AND action='INSERT'")).isOne();
        for (String command : new String[] {
            "UPDATE audit_log SET action='fake'", "DELETE FROM audit_log", "TRUNCATE audit_log",
            "INSERT INTO audit_log SELECT * FROM audit_log LIMIT 1",
            "DELETE FROM flyway_schema_history",
            "ALTER TABLE apartment DISABLE TRIGGER audit_row"
        }) {
            var savepoint = connection.setSavepoint();
            try (var statement = connection.createStatement()) {
                assertThatThrownBy(() -> statement.execute(command)).isInstanceOfSatisfying(SQLException.class,
                    error -> assertThat(error.getSQLState()).isEqualTo("42501"));
            }
            connection.rollback(savepoint);
        }
    }

    @Test
    void rollbackRemovesBothMutationAndAudit() throws SQLException {
        db.update(ADD_APARTMENT, "ROLLBACK");
        assertThat(count("action='INSERT'")).isOne();
        connection.rollback();
        assertThat(count("action='INSERT'")).isZero();
        assertThat(db.queryForObject("SELECT count(*) FROM apartment WHERE code='ROLLBACK'", Integer.class)).isZero();
    }

    @Test
    void auditFailureAbortsBusinessWrite() throws SQLException {
        db.execute("SET LOCAL app.actor_id = '" + UUID.randomUUID() + "'");
        assertThatThrownBy(() -> db.update(ADD_APARTMENT, "INVALID"))
            .isInstanceOf(org.springframework.dao.DataIntegrityViolationException.class);
        connection.rollback();
        assertThat(db.queryForObject("SELECT count(*) FROM apartment WHERE code='INVALID'", Integer.class)).isZero();
    }

    @Test
    void passwordChangesAndIdentityUsernamesAreRedactedOnBothSides() {
        db.update("UPDATE app_user SET password_hash='new-secret', username='123456789012' WHERE id=?", ACTOR);
        var row = db.queryForMap("SELECT before_data, after_data FROM audit_log WHERE entity_id=?", ACTOR);
        assertThat(row.toString()).contains("[REDACTED]").doesNotContain("hash-a", "new-secret", "123456789012");
    }

    @Test
    void residentIdentityAndPhoneAreMasked() {
        db.update("""
            INSERT INTO resident VALUES (gen_random_uuid(), 'Sensitive name', '123456789012',
                DATE '1991-04-23', 'OTHER', '0987654321')
            """);
        var data = db.queryForObject("SELECT after_data FROM audit_log WHERE entity_type='Resident'", String.class);
        assertThat(data).contains("identityNo", "birthDate", "[REDACTED]")
            .doesNotContain("123456789012", "1991-04-23", "0987654321", "Sensitive name");
    }

    @Test
    void nestedDetailsAndMalformedJsonAreSafe() {
        db.update("""
            INSERT INTO residence_change (id, household_id, requested_by, change_type, effective_from, status, details)
            SELECT gen_random_uuid(), id, ?, 'MOVE_IN', current_date, 'PENDING',
                '{"people":[{"identityNo":"private-a","phone":"private-b","is_head":true}],"reason":"private-c"}'
            FROM household LIMIT 1
            """, ACTOR);
        db.update("UPDATE residence_change SET details='private-invalid-json'");
        var row = db.queryForMap("""
            SELECT before_data, after_data, before_data::jsonb #>> '{details,people,0,isHead}' AS head
            FROM audit_log WHERE action='UPDATE'
            """);
        assertThat(row.get("head")).isEqualTo("true");
        assertThat(row.toString()).contains("[REDACTED]").doesNotContain("private-");
    }

    @Test
    void onlyAttachmentMetadataIsAudited() {
        db.update("""
            INSERT INTO ticket (id, household_id, created_by, category, title, description, status, created_at)
            SELECT gen_random_uuid(), id, ?, 'OTHER', 'private-title', 'private-description', 'OPEN', now()
            FROM household LIMIT 1
            """, ACTOR);
        db.update("""
            INSERT INTO ticket_attachment
            SELECT gen_random_uuid(), id, 'private-file.pdf', 'application/pdf', 4, ?, now() FROM ticket
            """, ACTOR);
        db.update("INSERT INTO ticket_attachment_content SELECT id, decode('deadbeef','hex') FROM ticket_attachment");
        assertThat(count("action='INSERT'")).isEqualTo(2);
        var data = db.queryForList("SELECT after_data FROM audit_log WHERE action='INSERT'", String.class);
        assertThat(data.toString()).contains("sizeBytes", "application/pdf").doesNotContain("deadbeef", "private-");
    }

    @Test
    void paymentCredentialsAndReceiptSnapshotsAreRedacted() {
        db.update("""
            INSERT INTO payment_intent (id, household_id, created_by, provider_code, merchant_order_id,
                idempotency_key, expected_amount, currency, status, expires_at, version, qr_content, checkout_url)
            SELECT gen_random_uuid(), id, ?, 'BANK', 'order', 'private-key', 100, 'VND',
                'PENDING', now(), 1, 'private-qr', 'private-link' FROM household LIMIT 1
            """, ACTOR);
        db.update("""
            INSERT INTO payment (id, household_id, payment_no, channel, amount, paid_at, status)
            SELECT gen_random_uuid(), id, 'P', 'CASH', 100, now(), 'POSTED' FROM household LIMIT 1
            """);
        db.update("""
            INSERT INTO receipt SELECT gen_random_uuid(), id, 'R', now(),
                '{"items":[{"accessToken":"private-token","signature":"private-sign","api_key":"private-api",
                 "secret":"private-secret","dataBase64":"private-file","amount":100}]}' FROM payment
            """);
        var data = db.queryForList("SELECT after_data FROM audit_log WHERE action='INSERT'", String.class);
        assertThat(data.toString()).contains("qrContent", "checkoutUrl", "[REDACTED]", "items")
            .doesNotContain("private-", "dataBase64");
    }

    private static void context(JdbcTemplate session, UUID actor, String request) {
        session.queryForMap("SELECT set_config('app.actor_id', ?, true) AS actor, "
            + "set_config('app.request_id', ?, true) AS request", actor.toString(), request);
    }

    @Test
    void actorAndRequestAreTakenFromTransactionContext() {
        context(db, ACTOR, "test-request");
        db.update(ADD_APARTMENT, "CONTEXT");
        assertThat(db.queryForObject("SELECT actor_id FROM audit_log WHERE request_id='test-request'", UUID.class))
            .isEqualTo(ACTOR);
    }

    @Test
    void reusedConnectionDoesNotLeakContextAcrossTransactions() throws SQLException {
        context(db, ACTOR, "previous");
        db.update(ADD_APARTMENT, "PREVIOUS");
        connection.rollback();
        db.update(ADD_APARTMENT, "SYSTEM");
        assertThat(count("action='INSERT' AND request_id<>'previous' AND actor_id IS NULL")).isOne();
    }

    @Test
    void overlappingTransactionsUseIndependentContexts() throws SQLException {
        try (var other = SOURCE.getConnection()) {
            var second = session(other);
            context(db, ACTOR, "first");
            context(second, SECOND_ACTOR, "second");
            db.update(ADD_APARTMENT, "FIRST");
            second.update(ADD_APARTMENT, "SECOND");
            assertThat(db.queryForObject("SELECT actor_id FROM audit_log WHERE request_id='first'", UUID.class))
                .isEqualTo(ACTOR);
            assertThat(second.queryForObject("SELECT actor_id FROM audit_log WHERE request_id='second'", UUID.class))
                .isEqualTo(SECOND_ACTOR);
            other.rollback();
        }
    }
}
