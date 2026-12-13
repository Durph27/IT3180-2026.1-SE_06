package com.bluemoon.backend;

import com.bluemoon.backend.api.Contract;
import com.bluemoon.backend.repository.DomainStore;
import com.bluemoon.backend.service.VietQrService;
import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;

import static com.bluemoon.backend.api.Values.*;
import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "spring.datasource.url=jdbc:h2:mem:vietqr_reports;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
        "spring.datasource.username=sa",
        "spring.datasource.password=",
        "app.bootstrap.password=Vietqr-reports-password!",
        "app.vietqr.bank-bin=970422",
        "app.vietqr.bank-name=MB Bank",
        "app.vietqr.account-no=0987654321",
        "app.vietqr.account-name=BAN QUAN TRI BLUEMOON",
        "app.vietqr.sepay-webhook-api-key=test-sepay-secret",
        "app.vietqr.gateway-webhook-secret=test-hmac-secret",
        "app.vietqr.simulation-enabled=true",
        "logging.level.root=WARN"
})
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class VietQrAndReportsTests {
    @LocalServerPort int port;
    @Autowired Contract contract;
    @Autowired DomainStore db;
    @Autowired VietQrService vietQrService;

    private final HttpClient client = HttpClient.newHttpClient();
    private final Map<String, String> roleIds = new HashMap<>();
    private String adminToken;
    private String managerToken;
    private String accountantToken;

    record Reply(int status, Map<String, Object> body, HttpResponse<byte[]> response) {}

    @BeforeAll
    void setUp() throws Exception {
        adminToken = login("admin", "Vietqr-reports-password!");
        var rolesReply = call("GET", "/roles?size=100", null, adminToken, null);
        assertThat(rolesReply.status()).isEqualTo(200);
        for (var role : objects(rolesReply.body().get("content"))) {
            roleIds.put(text(role, "code"), text(role, "id"));
        }
        managerToken = createUserAndLogin("MANAGER", null);
        accountantToken = createUserAndLogin("ACCOUNTANT", null);
    }

    @Test
    void emvQrContainsValidNapasAndCrcChecksums() {
        String qr = vietQrService.generateEmvQr(new BigDecimal("150000"), "BM P101 BM261212ABCD1234");
        assertThat(qr)
                .startsWith("000201010212")
                .contains("A000000727")
                .contains("970422")
                .contains("0987654321")
                .contains("QRIBFTTA")
                .contains("5303704")
                .contains("5406150000")
                .contains("5802VN")
                .contains("BM P101 BM261212ABCD1234");
        assertThat(VietQrService.verifyEmvCrc(qr)).isTrue();
    }

    @Test
    void residentCreatesVietQrSettlesViaSePayWebhookAndUpdatesReportsWithRbac() throws Exception {
        // 1. Setup building, apartment, 2 households, resident user
        var building = postCreated("/buildings", map("code", unique(), "name", "BlueMoon", "address", "Hà Nội"), managerToken);
        var apt1 = postCreated("/apartments", map("buildingId", id(building), "code", "P101-" + unique(), "floorNo", 1, "areaM2", "80.00"), managerToken);
        var apt2 = postCreated("/apartments", map("buildingId", id(building), "code", "P102-" + unique(), "floorNo", 1, "areaM2", "60.00"), managerToken);

        var hh1 = postCreated("/households", map("code", "HH1-" + unique()), managerToken);
        var hh2 = postCreated("/households", map("code", "HH2-" + unique()), managerToken);

        var occ1 = postCreated("/occupancies", map("householdId", id(hh1), "apartmentId", id(apt1), "validFrom", today().minusMonths(2).toString()), managerToken);
        var occ2 = postCreated("/occupancies", map("householdId", id(hh2), "apartmentId", id(apt2), "validFrom", today().minusMonths(2).toString()), managerToken);

        var res1 = postCreated("/residents", map("fullName", "Nguyễn Văn Cư Dân", "birthDate", "1992-04-10", "gender", "MALE", "identityNo", unique() + "001"), managerToken);
        postCreated("/households/" + id(hh1) + "/members", map("residentId", id(res1), "relationship", "HEAD", "isHead", true, "validFrom", today().minusMonths(2).toString()), managerToken);
        String residentToken = createUserAndLogin("RESIDENT", id(res1));

        // 2. Accountant creates fee type, period, invoices and issues period
        var feeType = postCreated("/fee-types", map("code", unique(), "name", "Phí quản lý", "basis", "PER_M2", "mandatory", true, "active", true), accountantToken);
        var period = postCreated("/billing-periods", map("code", "P-" + unique(), "startDate", today().minusDays(10).toString(), "endDate", today().toString(), "snapshotDate", today().toString(), "dueDate", today().plusDays(10).toString()), accountantToken);
        var inv1 = postCreated("/invoices", map("occupancyId", id(occ1), "periodId", id(period)), accountantToken);
        var inv2 = postCreated("/invoices", map("occupancyId", id(occ2), "periodId", id(period)), accountantToken);

        var line1 = postLine(id(inv1), 0, map("feeTypeId", id(feeType), "description", "Phí quản lý T12", "quantity", "80.000", "unitPrice", "5000.00"));
        var line2 = postLine(id(inv2), 0, map("feeTypeId", id(feeType), "description", "Phí quản lý T12", "quantity", "60.000", "unitPrice", "5000.00"));

        assertThat(call("POST", "/billing-periods/" + id(period) + "/issue", null, accountantToken, unique()).status()).isEqualTo(200);

        // 3. Resident creates VietQR PaymentIntent for inv1 (400,000.00 VND)
        var intentPayload = map(
                "householdId", id(hh1),
                "providerCode", "SEPAY",
                "channel", "QR",
                "currency", "VND",
                "items", List.of(map("invoiceLineId", id(line1), "amount", "400000.00"))
        );
        var createIntent = call("POST", "/payment-intents", intentPayload, residentToken, unique());
        assertThat(createIntent.status()).as(createIntent.body().toString()).isEqualTo(201);
        String intentId = id(createIntent.body());
        String orderId = text(createIntent.body(), "merchantOrderId");
        assertThat(text(createIntent.body(), "status")).isEqualTo("PENDING");
        assertThat(text(createIntent.body(), "expectedAmount")).isEqualTo("400000.00");
        assertThat(VietQrService.verifyEmvCrc(text(createIntent.body(), "qrContent"))).isTrue();

        // 4. Re-creating identical selection reuses active PENDING intent
        var reusedIntent = call("POST", "/payment-intents", intentPayload, residentToken, unique());
        assertThat(reusedIntent.status()).isEqualTo(201);
        assertThat(id(reusedIntent.body())).isEqualTo(intentId);

        // 5. While PENDING, manual accountant payment on the same line is blocked with 409 TARGET_RESERVED
        var manualConflict = call("POST", "/payments", map(
                "householdId", id(hh1),
                "channel", "CASH",
                "amount", "400000.00",
                "paidAt", java.time.Instant.now().minusSeconds(5).toString(),
                "allocations", List.of(map("invoiceLineId", id(line1), "amount", "400000.00"))
        ), accountantToken, unique());
        assertThat(manualConflict.status()).isEqualTo(409);

        // 6. SePay webhook rejects bad API key (401)
        var badWebhook = callWebhook("/webhooks/sepay", "Apikey wrong-key", map("id", 9001, "transferType", "in", "transferAmount", 400000, "content", "BM " + orderId));
        assertThat(badWebhook.status()).isEqualTo(401);

        // 7. SePay webhook ignores outgoing transfer
        var outWebhook = callWebhook("/webhooks/sepay", "Apikey test-sepay-secret", map("id", 9002, "transferType", "out", "transferAmount", 400000, "content", "BM " + orderId));
        assertThat(outWebhook.status()).isEqualTo(200);
        assertThat(text(outWebhook.body(), "result")).isEqualTo("IGNORED");

        // 8. SePay webhook with mismatched amount goes to REVIEW_REQUIRED without settling
        var mismatchWebhook = callWebhook("/webhooks/sepay", "Apikey test-sepay-secret", map(
                "id", 9003,
                "transferType", "in",
                "transferAmount", 350000,
                "referenceCode", "FT-MISMATCH",
                "content", "BM " + orderId
        ));
        assertThat(mismatchWebhook.status()).isEqualTo(200);
        assertThat(text(mismatchWebhook.body(), "result")).isEqualTo("REVIEW_REQUIRED");
        assertThat(text(call("GET", "/payment-intents/" + intentId, null, residentToken, null).body(), "status")).isEqualTo("PENDING");

        // 9. Valid SePay webhook settles payment, receipt, and invoice
        var sepayPayload = map(
                "id", 9004,
                "gateway", "MBBank",
                "transactionDate", "2026-12-12 11:30:00",
                "accountNumber", "0987654321",
                "transferType", "in",
                "transferAmount", 400000,
                "referenceCode", "FT2634600123",
                "content", "BM " + text(apt1, "code") + " " + orderId
        );
        var okWebhook = callWebhook("/webhooks/sepay", "Apikey test-sepay-secret", sepayPayload);
        assertThat(okWebhook.status()).isEqualTo(200);
        assertThat(text(okWebhook.body(), "result")).isEqualTo("PROCESSED");

        // 10. Duplicate identical SePay webhook returns DUPLICATE and does not double-record
        var dupWebhook = callWebhook("/webhooks/sepay", "Apikey test-sepay-secret", sepayPayload);
        assertThat(dupWebhook.status()).isEqualTo(200);
        assertThat(text(dupWebhook.body(), "result")).isEqualTo("DUPLICATE");

        // 11. Resident polls intent -> SUCCEEDED with paymentId; invoice is PAID; receipt PDF works
        var settledIntent = call("GET", "/payment-intents/" + intentId, null, residentToken, null);
        assertThat(settledIntent.status()).isEqualTo(200);
        assertThat(text(settledIntent.body(), "status")).isEqualTo("SUCCEEDED");
        String paymentId = text(settledIntent.body(), "paymentId");
        assertThat(paymentId).isNotBlank();

        var inv1After = call("GET", "/invoices/" + id(inv1), null, residentToken, null);
        assertThat(text(inv1After.body(), "status")).isEqualTo("PAID");

        var receipt = call("GET", "/payments/" + paymentId + "/receipt", null, residentToken, null);
        assertThat(receipt.status()).isEqualTo(200);
        var pdfReply = callRaw("GET", "/receipts/" + id(receipt.body()) + "/pdf", residentToken);
        assertThat(pdfReply.statusCode()).isEqualTo(200);

        // 12. Cancel & simulate flow on inv2 (300,000.00 VND): create -> cancel -> re-create -> simulate
        var intent2 = call("POST", "/payment-intents", map(
                "householdId", id(hh2),
                "providerCode", "SEPAY",
                "channel", "QR",
                "currency", "VND",
                "items", List.of(map("invoiceLineId", id(line2), "amount", "300000.00"))
        ), adminToken, unique());
        // Wait: admin does not hold payment-intent.create in default policy, test cancellation with accountant? No, RESIDENT holds it, so let's add RESIDENT for hh2 or verify cancel with admin?
        // Actually seeded ADMIN only has user/role/rbac/audit! Verify hh1's cancel flow on a campaign contribution first!
        assertThat(intent2.status()).isEqualTo(403);

        var campaign = postCreated("/contribution-campaigns", map(
                "name", "Ủng hộ đồng bào",
                "purpose", "Quỹ thiện nguyện",
                "startDate", today().minusDays(1).toString(),
                "endDate", today().plusDays(10).toString(),
                "suggestedAmount", "100000.00"
        ), accountantToken);
        var contrib = postCreated("/contribution-campaigns/" + id(campaign) + "/contributions", map(
                "householdId", id(hh1),
                "pledgedAmount", null
        ), residentToken);
        var contribIntent = call("POST", "/payment-intents", map(
                "householdId", id(hh1),
                "providerCode", "SEPAY",
                "channel", "QR",
                "currency", "VND",
                "items", List.of(map("contributionId", id(contrib), "amount", "100000.00"))
        ), residentToken, unique());
        assertThat(contribIntent.status()).isEqualTo(201);

        // Cancel it then re-create and simulate
        var cancelled = call("POST", "/payment-intents/" + id(contribIntent.body()) + "/cancel", map("version", 0), residentToken, null);
        assertThat(cancelled.status()).isEqualTo(200);
        assertThat(text(cancelled.body(), "status")).isEqualTo("CANCELLED");

        var recreated = call("POST", "/payment-intents", map(
                "householdId", id(hh1),
                "providerCode", "SEPAY",
                "channel", "QR",
                "currency", "VND",
                "items", List.of(map("contributionId", id(contrib), "amount", "100000.00"))
        ), residentToken, unique());
        assertThat(recreated.status()).isEqualTo(201);
        var simulated = call("POST", "/payment-intents/" + id(recreated.body()) + "/simulate-sepay", null, residentToken, null);
        assertThat(simulated.status()).isEqualTo(200);
        assertThat(text(simulated.body(), "status")).isEqualTo("SUCCEEDED");

        // 13. Financial Reports & RBAC checks (US14)
        String from = today().minusDays(30).toString();
        String to = today().plusDays(1).toString();

        var managerRevenue = call("GET", "/reports/revenue?from=" + from + "&to=" + to, null, managerToken, null);
        assertThat(managerRevenue.status()).isEqualTo(200);
        assertThat(text(managerRevenue.body(), "totalCollected")).isEqualTo("500000.00");

        var managerDebts = call("GET", "/reports/debts?periodId=" + id(period), null, managerToken, null);
        assertThat(managerDebts.status()).isEqualTo(200);
        assertThat(objects(managerDebts.body().get("content"))).hasSize(1);
        assertThat(text(objects(managerDebts.body().get("content")).getFirst(), "outstandingAmount")).isEqualTo("300000.00");

        var managerContribs = call("GET", "/reports/contributions?campaignId=" + id(campaign), null, managerToken, null);
        assertThat(managerContribs.status()).isEqualTo(200);
        assertThat(objects(managerContribs.body().get("content"))).hasSize(1);
        assertThat(text(objects(managerContribs.body().get("content")).getFirst(), "paidAmount")).isEqualTo("100000.00");

        // MANAGER cannot export CSV (403); RESIDENT cannot view reports (403); ACCOUNTANT can export UTF-8 BOM CSV (200)
        assertThat(callRaw("GET", "/reports/revenue/export?from=" + from + "&to=" + to, managerToken).statusCode()).isEqualTo(403);
        assertThat(callRaw("GET", "/reports/debts/export", managerToken).statusCode()).isEqualTo(403);
        assertThat(call("GET", "/reports/revenue?from=" + from + "&to=" + to, null, residentToken, null).status()).isEqualTo(403);

        var csvRevenue = callRaw("GET", "/reports/revenue/export?from=" + from + "&to=" + to, accountantToken);
        assertThat(csvRevenue.statusCode()).isEqualTo(200);
        assertThat(csvRevenue.headers().firstValue("Content-Type").orElse("")).contains("text/csv");
        String csvText = new String(csvRevenue.body(), StandardCharsets.UTF_8);
        assertThat(csvText).startsWith("\uFEFF").contains("400000.00").contains("100000.00");

        var csvDebts = callRaw("GET", "/reports/debts/export?periodId=" + id(period), accountantToken);
        assertThat(csvDebts.statusCode()).isEqualTo(200);
        assertThat(new String(csvDebts.body(), StandardCharsets.UTF_8)).contains("300000.00");
    }

    private String unique() { return UUID.randomUUID().toString().substring(0, 8); }
    private String id(Map<String, Object> row) { return text(row, "id"); }

    private String createUserAndLogin(String role, String residentId) throws Exception {
        String username = "u" + unique();
        var user = postCreated("/users", map(
                "username", username,
                "displayName", "Test " + role,
                "password", "User-test-password!",
                "residentId", residentId
        ), adminToken);
        assertThat(call("PUT", "/users/" + id(user) + "/roles", map("roleIds", List.of(roleIds.get(role))), adminToken, null).status()).isEqualTo(200);
        return login(username, "User-test-password!");
    }

    private String login(String username, String password) throws Exception {
        var reply = call("POST", "/auth/login", map("username", username, "password", password), null, null);
        assertThat(reply.status()).as(reply.body().toString()).isEqualTo(200);
        return text(reply.body(), "accessToken");
    }

    private Map<String, Object> postCreated(String path, Map<String, Object> body, String token) throws Exception {
        var reply = call("POST", path, body, token, null);
        assertThat(reply.status()).as(path + ": " + reply.body()).isEqualTo(201);
        return reply.body();
    }

    private Map<String, Object> postLine(String invoiceId, long version, Map<String, Object> body) throws Exception {
        var request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/invoices/" + invoiceId + "/lines"))
                .header("Content-Type", "application/json")
                .header("Authorization", "Bearer " + accountantToken)
                .header("If-Match", "\"" + version + "\"")
                .POST(HttpRequest.BodyPublishers.ofString(contract.json.writeValueAsString(body)))
                .build();
        var res = client.send(request, HttpResponse.BodyHandlers.ofByteArray());
        assertThat(res.statusCode()).isEqualTo(201);
        return object(contract.json.readValue(res.body(), Object.class));
    }

    private Reply call(String method, String path, Object body, String token, String idempotencyKey) throws Exception {
        var builder = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api" + path))
                .header("Content-Type", "application/json");
        if (token != null) builder.header("Authorization", "Bearer " + token);
        if (idempotencyKey != null) builder.header("Idempotency-Key", idempotencyKey);
        builder.method(method, body == null
                ? HttpRequest.BodyPublishers.noBody()
                : HttpRequest.BodyPublishers.ofString(contract.json.writeValueAsString(body)));
        var res = client.send(builder.build(), HttpResponse.BodyHandlers.ofByteArray());
        Object parsed = res.body().length == 0 ? Map.of() : contract.json.readValue(res.body(), Object.class);
        return new Reply(res.statusCode(), parsed instanceof List<?> ? map("items", parsed) : object(parsed), res);
    }

    private Reply callWebhook(String path, String authHeader, Object body) throws Exception {
        var builder = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api" + path))
                .header("Content-Type", "application/json");
        if (authHeader != null) builder.header("Authorization", authHeader);
        builder.POST(HttpRequest.BodyPublishers.ofString(contract.json.writeValueAsString(body)));
        var res = client.send(builder.build(), HttpResponse.BodyHandlers.ofByteArray());
        Object parsed = res.body().length == 0 ? Map.of() : contract.json.readValue(res.body(), Object.class);
        return new Reply(res.statusCode(), object(parsed), res);
    }

    private HttpResponse<byte[]> callRaw(String method, String path, String token) throws Exception {
        var builder = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api" + path))
                .header("Authorization", "Bearer " + token)
                .method(method, HttpRequest.BodyPublishers.noBody());
        return client.send(builder.build(), HttpResponse.BodyHandlers.ofByteArray());
    }
}
