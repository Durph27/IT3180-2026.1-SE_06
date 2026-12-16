package com.bluemoon.backend;

import java.sql.SQLException;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@EnabledIfEnvironmentVariable(named = "TEST_POSTGRES_URL", matches = ".+")
class PostgresAuditLogApiTests extends AuditLogApiTests {
    private static final PostgresTestSchema SCHEMA = new PostgresTestSchema();

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) throws SQLException {
        SCHEMA.register(registry);
    }

    @AfterAll
    static void removeTestSchema() throws SQLException {
        SCHEMA.drop();
    }
}
