package com.bluemoon.backend;

import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.UUID;
import org.springframework.test.context.DynamicPropertyRegistry;

/** Isolate Spring HTTP tests from the configured application's database and Flyway credentials. */
final class PostgresTestSchema {
    private final String schema = "api_test_" + UUID.randomUUID().toString().replace("-", "");
    private final String url = System.getenv("TEST_POSTGRES_URL");
    private final String user = System.getenv().getOrDefault("TEST_POSTGRES_USER", "postgres");
    private final String password = System.getenv().getOrDefault("TEST_POSTGRES_PASSWORD", "");

    void register(DynamicPropertyRegistry registry) throws SQLException {
        execute("CREATE SCHEMA " + schema);
        registry.add("spring.datasource.url", () -> url);
        registry.add("spring.datasource.username", () -> user);
        registry.add("spring.datasource.password", () -> password);
        registry.add("spring.datasource.hikari.schema", () -> schema);
        registry.add("spring.flyway.default-schema", () -> schema);
        registry.add("FLYWAY_USERNAME", () -> "");
        registry.add("FLYWAY_PASSWORD", () -> "");
    }

    void drop() throws SQLException {
        execute("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
    }

    private void execute(String sql) throws SQLException {
        try (var connection = DriverManager.getConnection(url, user, password);
                var statement = connection.createStatement()) {
            statement.execute(sql);
        }
    }
}
