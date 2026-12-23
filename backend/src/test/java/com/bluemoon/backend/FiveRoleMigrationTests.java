package com.bluemoon.backend;

import java.sql.DriverManager;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import static org.assertj.core.api.Assertions.*;

class FiveRoleMigrationTests {
    @Test void seedCanBeReappliedWithoutOverwritingExistingData() throws Exception {
        String url = "jdbc:h2:mem:seed_reapply;MODE=PostgreSQL;DB_CLOSE_DELAY=-1";
        try (var connection = DriverManager.getConnection(url, "sa", "");
             var sql = connection.createStatement()) {
            // Keep H2's CHECK constraint session alive when the seed is reapplied.
            var dataSource = new SingleConnectionDataSource(connection, true);
            Flyway.configure().dataSource(dataSource).load().migrate();
            sql.execute("UPDATE building SET name='Existing name' WHERE code='B1'");
            org.springframework.jdbc.datasource.init.ScriptUtils.executeSqlScript(connection,
                    new org.springframework.core.io.ClassPathResource("db/migration/V8__generate_data.sql"));
            try (var rows = sql.executeQuery("SELECT name FROM building WHERE code='B1'")) {
                assertThat(rows.next()).isTrue();
                assertThat(rows.getString(1)).isEqualTo("Existing name");
            }
            try (var rows = sql.executeQuery("SELECT COUNT(*) FROM apartment")) {
                assertThat(rows.next()).isTrue();
                assertThat(rows.getInt(1)).isEqualTo(1200);
            }
            try (var rows = sql.executeQuery(
                    "SELECT COUNT(*) FROM household h WHERE (SELECT COUNT(*) FROM vehicle v WHERE v.household_id=h.id AND v.registered_to IS NULL) NOT BETWEEN 1 AND 2")) {
                assertThat(rows.next()).isTrue();
                assertThat(rows.getInt(1)).isEqualTo(0);
            }
            try (var rows = sql.executeQuery(
                    "SELECT COUNT(DISTINCT p.id) FROM (SELECT REGEXP_REPLACE(UPPER(plate_no), '[^A-Z0-9]', '') AS k, id FROM vehicle) p")) {
                assertThat(rows.next()).isTrue();
                int totalVehicles = rows.getInt(1);
                assertThat(totalVehicles).isBetween(600, 1200);
                try (var distinctKeys = sql.executeQuery(
                        "SELECT COUNT(DISTINCT REGEXP_REPLACE(UPPER(plate_no), '[^A-Z0-9]', '')) FROM vehicle")) {
                    assertThat(distinctKeys.next()).isTrue();
                    assertThat(distinctKeys.getInt(1)).isEqualTo(totalVehicles);
                }
            }
            try (var rows = sql.executeQuery(
                    "SELECT COUNT(*) FROM service_subscription WHERE provider_id='80000000-0000-0000-0000-000000000001'")) {
                assertThat(rows.next()).isTrue();
                assertThat(rows.getInt(1)).isEqualTo(600);
            }
        }
    }

    @Test void registrationRemovalHandlesExistingAndMissingTable() throws Exception {
        for (boolean alreadyRemoved : new boolean[] { false, true }) {
            String url = "jdbc:h2:mem:registration_removal_" + alreadyRemoved
                    + ";MODE=PostgreSQL;DB_CLOSE_DELAY=-1";
            Flyway.configure().dataSource(url, "sa", "").target("5").load().migrate();
            try (var connection = DriverManager.getConnection(url, "sa", "");
                 var sql = connection.createStatement()) {
                if (alreadyRemoved) sql.execute("DROP TABLE account_registration");
                var result = Flyway.configure().dataSource(url, "sa", "").target("6").load().migrate();
                assertThat(result.migrationsExecuted).isEqualTo(1);
                try (var tables = connection.getMetaData().getTables(null, "PUBLIC", "ACCOUNT_REGISTRATION", null)) {
                    assertThat(tables.next()).isFalse();
                }
            }
        }
    }

    @Test void existingManagerReceivesAccountPermissionsOnUpgrade() throws Exception {
        String url = "jdbc:h2:mem:manager_upgrade;MODE=PostgreSQL;DB_CLOSE_DELAY=-1";
        try (var connection = DriverManager.getConnection(url, "sa", ""); var sql = connection.createStatement()) {
            // Keep H2's original CHECK constraint session alive through the seed migration.
            var dataSource = new SingleConnectionDataSource(connection, true);
            Flyway.configure().dataSource(dataSource).target("2").load().migrate();
            sql.execute("INSERT INTO app_role VALUES ('00000000-0000-0000-0000-000000000001','MANAGER','Manager')");
            int index = 2;
            for (String code : java.util.List.of("user.read", "user.write", "user.manage", "rbac.manage")) {
                String id = String.format("00000000-0000-0000-0000-%012d", index++);
                sql.execute("INSERT INTO app_permission VALUES ('"+id+"','"+code+"','"+code+"')");
            }
            Flyway.configure().dataSource(dataSource).load().migrate();
            var granted = new java.util.ArrayList<String>();
            try (var rows = sql.executeQuery("SELECT p.code FROM role_permission rp JOIN app_permission p ON p.id=rp.permission_id")) {
                while (rows.next()) granted.add(rows.getString(1));
            }
            assertThat(granted).containsExactlyInAnyOrder("user.read", "user.write", "user.manage");
        }
    }
    @Test void existingNoticeGrantsMoveToManagerOnUpgrade() throws Exception {
        String url = "jdbc:h2:mem:notice_upgrade;MODE=PostgreSQL;DB_CLOSE_DELAY=-1";
        try (var connection = DriverManager.getConnection(url, "sa", "")) {
            var source = new SingleConnectionDataSource(connection, true);
            Flyway.configure().dataSource(source).target("14").load().migrate();
            var db = new org.springframework.jdbc.core.JdbcTemplate(source);
            for (String role : java.util.List.of("ADMIN", "MANAGER"))
                db.update("INSERT INTO app_role VALUES (?, ?, ?)", java.util.UUID.randomUUID(), role, role);
            for (String code : java.util.List.of("notice.write", "notice.delivery.read", "audit.read"))
                db.update("INSERT INTO app_permission VALUES (?, ?, ?)", java.util.UUID.randomUUID(), code, code);
            db.update("""
                INSERT INTO role_permission SELECT r.id, p.id FROM app_role r CROSS JOIN app_permission p
                WHERE r.code = 'ADMIN' OR (r.code = 'MANAGER' AND p.code = 'notice.delivery.read')
                """);

            Flyway.configure().dataSource(source).target("15").load().migrate();
            var grants = db.queryForList("""
                SELECT r.code || ':' || p.code FROM role_permission rp
                JOIN app_role r ON r.id = rp.role_id JOIN app_permission p ON p.id = rp.permission_id
                """, String.class);
            assertThat(grants).containsExactlyInAnyOrder("ADMIN:audit.read", "MANAGER:notice.write", "MANAGER:notice.delivery.read");
        }
    }

    @Test void legacyRoleStopsUpgradeWithoutDeletingItsPermissionGrants() throws Exception {
        String url="jdbc:h2:mem:legacy_roles;MODE=PostgreSQL;DB_CLOSE_DELAY=-1";
        Flyway.configure().dataSource(url,"sa","").target("2").load().migrate();
        try (var connection=DriverManager.getConnection(url,"sa","");var sql=connection.createStatement()) {
            sql.execute("INSERT INTO app_role VALUES ('00000000-0000-0000-0000-000000000001','STAFF','Legacy staff')");
            sql.execute("INSERT INTO app_permission VALUES ('00000000-0000-0000-0000-000000000002','ticket.read','Legacy grant')");
            sql.execute("INSERT INTO role_permission VALUES ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002')");
            assertThatThrownBy(()->Flyway.configure().dataSource(url,"sa","").load().migrate())
                .isInstanceOf(org.flywaydb.core.api.FlywayException.class);
            try (var rows=sql.executeQuery("SELECT COUNT(*) FROM app_role r JOIN role_permission rp ON rp.role_id=r.id WHERE r.code='STAFF'")) {
                assertThat(rows.next()).isTrue();
                assertThat(rows.getInt(1)).isEqualTo(1);
            }
        }
    }
}
