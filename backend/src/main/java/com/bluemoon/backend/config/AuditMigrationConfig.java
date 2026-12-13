package com.bluemoon.backend.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.flyway.autoconfigure.FlywayConfigurationCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration(proxyBeanMethods = false)
public class AuditMigrationConfig {
    @Bean
    FlywayConfigurationCustomizer migrationCredentials(
            @Value("${spring.datasource.url}") String url,
            @Value("${FLYWAY_USERNAME:}") String user,
            @Value("${FLYWAY_PASSWORD:}") String password) {
        return configuration -> {
            if (!url.startsWith("jdbc:postgresql:")) return;
            if (user.isBlank() != password.isBlank()) {
                throw new IllegalStateException("Cần cấu hình cả FLYWAY_USERNAME và FLYWAY_PASSWORD.");
            }
            if (!user.isBlank()) {
                configuration.dataSource(url, user, password).initSql("SET ROLE bluemoon_migrator");
            }
        };
    }
}
