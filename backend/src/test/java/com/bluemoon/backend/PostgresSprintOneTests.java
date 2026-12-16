package com.bluemoon.backend;

import com.bluemoon.backend.security.Bootstrap;
import com.bluemoon.backend.service.AuditContextService;
import java.net.URI;
import java.net.http.*;
import java.sql.SQLException;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.support.TransactionTemplate;

import static com.bluemoon.backend.api.Values.*;
import static org.assertj.core.api.Assertions.*;

/** Runs the same HTTP suite in a fresh schema; never migrates the application's public schema. */
@EnabledIfEnvironmentVariable(named="TEST_POSTGRES_URL", matches=".+")
class PostgresSprintOneTests extends SprintOneTests {
    private static final PostgresTestSchema SCHEMA = new PostgresTestSchema();

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) throws SQLException {
        SCHEMA.register(registry);
        registry.add("app.vietqr.simulation-enabled", () -> "true");
        registry.add("app.vietqr.sepay-webhook-api-key", () -> "test-sepay-key");
    }

    @AfterAll
    static void removeTestSchema() throws SQLException {
        SCHEMA.drop();
    }

    private List<Map<String, Object>> events(Reply reply) {
        String request = reply.response().headers().firstValue("X-Request-Id").orElseThrow();
        return db.where("AuditLog", "requestId", request);
    }

    private String adminId() throws Exception {
        return id(object(call("GET", "/auth/me", null, admin, null).body().get("user")));
    }

    @Test
    void oneAuthenticatedWriteHasOneRowEventAndRejectedWritesHaveNone() throws Exception {
        var manager = user("MANAGER", null);
        var response = call("POST", "/buildings", map("code", unique(), "name", "BlueMoon",
            "address", "Hà Nội"), token(manager), null);
        assertThat(response.status()).isEqualTo(201);
        assertThat(events(response)).singleElement().satisfies(row -> assertThat(row)
            .containsEntry("actorId", id(manager)).containsEntry("action", "INSERT")
            .containsEntry("entityType", "Building").containsEntry("entityId", id(response.body())));
        var rollback = call("PUT", "/users/" + adminId() + "/roles", map("roleIds", List.of()), admin, null);
        assertThat(rollback.status()).isEqualTo(409);
        assertThat(events(rollback)).isEmpty();
        var request = rollback.response().headers().firstValue("X-Request-Id").orElseThrow();
        var page = call("GET", "/audit-logs?requestId=" + request, null, admin, null);
        assertThat(page.status()).isEqualTo(200);
        assertThat(page.body()).containsEntry("totalElements", 0);
    }

    @Test
    void onlyTicketMetadataIsRecordedForTheResident() throws Exception {
        var home = home();
        var person = resident();
        member(home, person, true);
        var account = user("RESIDENT", id(person));
        String residentToken = token(account);
        String png = "iVBORw0KGgoAAAANSUhEUgECAwQ=";
        var file = map("fileName", "private.png", "contentType", "image/png", "dataBase64", png);
        var reply = call("POST", "/tickets", map("householdId", home.household(), "category", "DATA_CORRECTION",
            "title", "Sửa hồ sơ", "description", "Kiểm tra thông tin cá nhân", "attachments", List.of(file)),
            residentToken, null);
        assertThat(reply.status()).as(reply.body().toString()).isEqualTo(201);
        var rows = events(reply);
        assertThat(rows).extracting(row -> row.get("entityType"))
            .containsExactlyInAnyOrder("Ticket", "TicketUpdate", "TicketAttachment");
        assertThat(rows).allSatisfy(row -> assertThat(row.get("actorId")).isEqualTo(id(account)));
        assertThat(rows.toString()).contains("image/png", "sizeBytes")
            .doesNotContain(png, "private.png", "Sửa hồ sơ", "Kiểm tra thông tin cá nhân");
    }

    @Test
    void sessionTrafficAndForbiddenWritesDoNotProduceEvents() throws Exception {
        var account = user("RESIDENT", null);
        var login = call("POST", "/auth/login", map("username", account.get("username"),
            "password", "User-test-password!"), null, null);
        assertThat(login.status()).isEqualTo(200);
        assertThat(events(login)).isEmpty();
        String token = text(login.body(), "accessToken");
        var denied = call("POST", "/buildings", map("code", unique(), "name", "B", "address", "Hà Nội"),
            token, null);
        assertThat(denied.status()).isEqualTo(403);
        assertThat(events(denied)).isEmpty();
        var profile = call("GET", "/auth/me", null, token, null);
        assertThat(profile.status()).isEqualTo(200);
        assertThat(events(profile)).isEmpty();
    }

    @Test
    void registrationUsesOneSystemRequestAndRedactsCredentials() throws Exception {
        String identity = cccd();
        residentWithCccd(identity);
        var reply = register(registration(identity));
        assertThat(reply.status()).isEqualTo(201);
        var rows = events(reply);
        assertThat(rows).extracting(row -> row.get("entityType")).containsExactlyInAnyOrder("AppUser", "UserRole");
        assertThat(rows).allSatisfy(row -> assertThat(row.get("actorId")).isNull());
        assertThat(rows.toString()).contains("[REDACTED]").doesNotContain(identity, REGISTER_PASSWORD, REGISTER_PHONE);
        assertThat(events(register(registration(identity)))).isEmpty();
    }

    @Test
    void cancelInvoiceStoresSanitizedReasonOnlyOnStatusTransition() throws Exception {
        var bill = draft();
        var reply = call("POST", "/invoices/" + bill.invoice() + "/cancel",
            map("version", 1, "reason", "Sai số liệu 0912 345 678"), admin, null);
        assertThat(reply.status()).as(reply.body().toString()).isEqualTo(200);
        assertThat(events(reply)).singleElement().satisfies(row -> {
            assertThat(object(row.get("beforeData"))).containsEntry("status", "DRAFT").doesNotContainKey("auditReason");
            assertThat(object(row.get("afterData"))).containsEntry("status", "CANCELLED")
                .containsEntry("auditReason", "Sai số liệu [REDACTED]");
        });
    }

    @Test
    void paymentRetryAndVoidDoNotDuplicateOrSpreadReasons() throws Exception {
        var bill = draft();
        issue(bill);
        var body = payment(bill, "300.00");
        String key = unique(), actor = adminId();
        var paid = call("POST", "/payments", body, admin, key);
        assertThat(paid.status()).isEqualTo(201);
        var rows = events(paid);
        assertThat(rows).extracting(row -> row.get("entityType")).contains("Payment", "PaymentAllocation", "Receipt");
        var audit = call("GET", "/audit-logs?requestId=" + rows.getFirst().get("requestId"), null, admin, null);
        assertThat(audit.status()).isEqualTo(200);
        assertThat(objects(audit.body().get("content"))).extracting(this::id)
            .containsExactlyInAnyOrderElementsOf(rows.stream().map(this::id).toList());
        assertThat(audit.body().toString()).doesNotContain("300.00", "amount=", "databaseUser", "idempotencyKey");
        assertThat(rows).allSatisfy(row -> assertThat(row.get("actorId")).isEqualTo(actor));
        var retry = call("POST", "/payments", body, admin, key);
        assertThat(retry.body()).isEqualTo(paid.body());
        assertThat(events(retry)).isEmpty();
        var cancelled = call("POST", "/payments/" + id(paid.body()) + "/void",
            map("reason", "Nhập sai"), admin, unique());
        assertThat(cancelled.status()).isEqualTo(200);
        assertThat(events(cancelled)).filteredOn(row -> row.toString().contains("auditReason"))
            .singleElement().satisfies(row -> {
                assertThat(row).containsEntry("entityType", "Payment").containsEntry("actorId", actor);
                assertThat(object(row.get("afterData"))).containsEntry("auditReason", "Nhập sai");
            });
    }

    private Reply createIntent() throws Exception {
        var bill = draft();
        issue(bill);
        var created = call("POST", "/payment-intents", map("householdId", bill.home().household(),
            "providerCode", "SEPAY", "channel", "QR", "currency", "VND",
            "items", List.of(map("invoiceLineId", bill.line(), "amount", "800.00"))), admin, unique());
        assertThat(created.status()).as(created.body().toString()).isEqualTo(201);
        return created;
    }

    @Test
    void expiredIntentsAreSystemChangesEvenDuringAnotherUsersCommand() throws Exception {
        String actor = adminId();
        String first = id(createIntent().body());
        db.update("PaymentIntent", first, map("expiresAt", Instant.now().minusSeconds(5).toString()));
        var second = createIntent();
        var rows = events(second);
        assertThat(rows).filteredOn(row -> first.equals(row.get("entityId"))).singleElement()
            .satisfies(row -> assertThat(row.get("actorId")).isNull());
        assertThat(rows).filteredOn(row -> "INSERT".equals(row.get("action"))).isNotEmpty()
            .allSatisfy(row -> assertThat(row.get("actorId")).isEqualTo(actor));
        String next = id(second.body());
        db.update("PaymentIntent", next, map("expiresAt", Instant.now().minusSeconds(5).toString()));
        var get = call("GET", "/payment-intents/" + next, null, admin, null);
        assertThat(get.body()).containsEntry("status", "EXPIRED");
        assertThat(events(get)).singleElement().satisfies(row -> assertThat(row.get("actorId")).isNull());
    }

    @Test
    void simulatedSettlementIsAttributedToOperatorAndRealWebhookToSystem() throws Exception {
        String actor = adminId();
        var simulated = call("POST", "/payment-intents/" + id(createIntent().body()) + "/simulate-sepay",
            null, admin, null);
        assertThat(simulated.status()).as(simulated.body().toString()).isEqualTo(200);
        assertThat(events(simulated)).isNotEmpty().allSatisfy(row ->
            assertThat(row).containsEntry("actorId", actor).doesNotContainEntry("action", "GATEWAY_SETTLE"));
        var intent = createIntent().body();
        var payload = map("id", 9004, "transferType", "in", "transferAmount", 800,
            "referenceCode", "FT" + unique(), "content", "BM " + intent.get("merchantOrderId"));
        var request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/webhooks/sepay"))
            .header("Authorization", "Apikey test-sepay-key").header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(contract.json.writeValueAsString(payload))).build();
        try (var client = HttpClient.newHttpClient()) {
            var reply = receive(client.send(request, HttpResponse.BodyHandlers.ofByteArray()));
            assertThat(reply.body()).containsEntry("result", "PROCESSED");
            var rows = events(reply);
            assertThat(rows).extracting(row -> row.get("entityType")).contains("PaymentEvent", "Payment", "Receipt");
            assertThat(rows).allSatisfy(row -> {
                assertThat(row.get("actorId")).isNull();
                assertThat(row.get("action")).isIn("INSERT", "UPDATE");
            });
            assertThat(events(receive(client.send(request, HttpResponse.BodyHandlers.ofByteArray())))).isEmpty();
        }
    }

    @Test
    void bootstrapIsIdempotentAndFailsIfTriggersAreDisabled(@Autowired Bootstrap bootstrap,
            @Autowired TransactionTemplate tx, @Autowired AuditContextService context) {
        tx.executeWithoutResult(status -> {
            // The parent suite grants extra permissions. Reconcile them inside a rollback-only test.
            bootstrap.run(null);
            int count = db.jdbc().queryForObject("SELECT count(*) FROM audit_log", Integer.class);
            bootstrap.run(null);
            assertThat(db.jdbc().queryForObject("SELECT count(*) FROM audit_log", Integer.class)).isEqualTo(count);
            db.jdbc().execute("ALTER TABLE building DISABLE TRIGGER audit_row");
            assertThatThrownBy(context::verifyTriggers).isInstanceOf(IllegalStateException.class);
            status.setRollbackOnly();
        });
    }
}
