package com.bluemoon.backend;

import com.bluemoon.backend.api.Contract;
import java.net.URI;
import java.net.http.*;
import java.time.OffsetDateTime;
import java.util.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;

import static com.bluemoon.backend.api.Values.*;
import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
    "spring.datasource.url=jdbc:h2:mem:audit_api;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa", "spring.datasource.password=",
    "app.bootstrap.password=Audit-api-test-password!", "logging.level.root=WARN"
})
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class AuditLogApiTests {
    private static final String PATH = "/audit-logs";
    private static final UUID ENTITY = UUID.randomUUID();
    private static final String FIRST = "10000000-0000-0000-0000-000000000001";
    private static final String SECOND = "10000000-0000-0000-0000-000000000002";
    private static final String LEGACY = "10000000-0000-0000-0000-000000000003";
    private static final String BROKEN = "10000000-0000-0000-0000-000000000004";
    @LocalServerPort int port;
    @Autowired Contract contract;
    @Autowired JdbcTemplate jdbc;
    private final HttpClient client = HttpClient.newHttpClient();
    private String token;
    private UUID actor;

    @BeforeAll
    void setUp() throws Exception {
        var login = call("POST", "/auth/login", map("username", "admin", "password", "Audit-api-test-password!"), 200);
        token = text(login, "accessToken");
        actor = jdbc.queryForObject("SELECT id FROM app_user WHERE username='admin'", UUID.class);
        insert(FIRST, actor, "UPDATE", "Invoice", "2001-01-01T00:00Z", "request-01",
            "{\"status\":\"DRAFT\",\"version\":0,\"amount\":\"43300.00\"}",
            "{\"status\":\"CANCELLED\",\"version\":1,\"auditReason\":\"Nhập sai thông tin\",\"passwordHash\":\"private\"}");
        insert(SECOND, null, "DELETE", "InvoiceLine", "2001-01-01T00:00Z", "request-01",
            "{\"version\":2,\"note\":\"private\"}", null);
        insert(LEGACY, actor, "POST", "users", "2001-01-02T00:00Z", "request-02", null, """
            {"request":{"username":"012345678901","password":"private","roleIds":["private","%s"]},
             "result":{"phone":"private","status":"ACTIVE","fullName":"private","newField":"private",
                       "items":[{"amount":"43300.00","status":"PAID","dataBase64":"private"}]}}
            """.formatted(ENTITY));
        insert(BROKEN, null, "GATEWAY_SETTLE", "PaymentIntent", "2001-01-03T00:00Z", "request-03",
            "{private", contract.json.writeValueAsString("{\"status\":\"SUCCEEDED\",\"qrContent\":\"private\"}"));
    }

    private void insert(String id, UUID user, String action, String type, String time, String request,
                        String before, String after) {
        jdbc.update("""
            INSERT INTO audit_log (id, actor_id, action, entity_type, entity_id, occurred_at, request_id,
                                   before_data, after_data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, UUID.fromString(id), user, action, type, ENTITY, OffsetDateTime.parse(time), request, before, after);
    }

    @AfterAll
    void closeClient() {
        client.close();
    }

    private Map<String, Object> call(String method, String path, Object body, int expected) throws Exception {
        var request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api" + path))
            .header("Content-Type", "application/json");
        if (token != null) request.header("Authorization", "Bearer " + token);
        request.method(method, body == null ? HttpRequest.BodyPublishers.noBody()
            : HttpRequest.BodyPublishers.ofString(contract.json.writeValueAsString(body)));
        var reply = client.send(request.build(), HttpResponse.BodyHandlers.ofString());
        assertThat(reply.statusCode()).as(method + " " + path).isEqualTo(expected);
        var response = object(contract.json.readValue(reply.body(), Object.class));
        String requestId = reply.headers().firstValue("X-Request-Id").orElseThrow();
        if (expected >= 400) {
            assertThat(response).containsEntry("requestId", requestId);
            contract.validate(response, object(contract.section("schemas").get("Error")), "error");
        } else if (path.startsWith(PATH)) {
            String schema = path.startsWith(PATH + "/") ? "AuditLog" : "AuditLogPage";
            contract.validate(response, object(contract.section("schemas").get(schema)), "audit");
            assertThat(reply.body()).doesNotContain("private", "012345678901", "43300.00", "databaseUser", "database_user");
        }
        return response;
    }

    private Map<String, Object> list(String query) throws Exception {
        return call("GET", PATH + "?" + query, null, 200);
    }

    private List<String> ids(String query) throws Exception {
        return objects(list(query).get("content")).stream().map(row -> text(row, "id")).toList();
    }

    @Test
    void defaultPageAndStableTies() throws Exception {
        String filter = "entityId=" + ENTITY;
        var page = list(filter);
        assertThat(page).containsEntry("page", 0).containsEntry("size", 20)
            .containsEntry("totalElements", 4).containsEntry("totalPages", 1);
        assertThat(ids(filter)).containsExactly(FIRST, SECOND, LEGACY, BROKEN);
        assertThat(ids(filter + "&sort=occurredAt,desc&size=2&page=1")).containsExactly(SECOND, FIRST);
        assertThat(ids(filter + "&sort=occurredAt,asc&size=2")).containsExactly(FIRST, SECOND);
        assertThat(ids(filter + "&sort=actorId,asc")).containsExactly(SECOND, BROKEN, FIRST, LEGACY);
        assertThat(list(filter + "&size=3&page=2147483647")).containsEntry("totalPages", 2)
            .containsEntry("content", List.of());
        assertThat(list("entityId=" + UUID.randomUUID())).containsEntry("totalPages", 0)
            .containsEntry("totalElements", 0).containsEntry("content", List.of());
    }

    @ParameterizedTest
    @ValueSource(strings = {"id", "actorId", "entityType", "entityId", "action", "occurredAt", "requestId"})
    void supportsEveryScalarSort(String field) throws Exception {
        String filter = "entityId=" + ENTITY + "&sort=" + field;
        var descending = ids(filter + ",desc");
        assertThat(descending).hasSize(4).isEqualTo(ids(filter + ",asc").reversed());
    }

    @Test
    void combinesExactFiltersAndSupportsHistoricalActions() throws Exception {
        assertThat(ids("actorId=" + actor)).containsExactly(FIRST, LEGACY);
        assertThat(ids("entityType=Invoice")).containsExactly(FIRST);
        assertThat(ids("entityType=invoice")).isEmpty();
        assertThat(ids("action=POST")).containsExactly(LEGACY);
        assertThat(ids("action=GATEWAY_SETTLE")).containsExactly(BROKEN);
        assertThat(ids("requestId=request-01")).containsExactly(FIRST, SECOND);
        String filter = "entityId=" + ENTITY + "&actorId=" + actor + "&entityType=Invoice&requestId=request-01";
        assertThat(ids(filter + "&action=UPDATE")).containsExactly(FIRST);
        assertThat(ids(filter + "&action=DELETE")).isEmpty();
        assertThat(ids("requestId=%27%20OR%201%3D1%20--")).isEmpty();
    }

    @Test
    void appliesHalfOpenBoundsInUtc() throws Exception {
        String from = "from=2001-01-01T07:00:00%2B07:00";
        String to = "to=2001-01-02T00:00:00Z";
        assertThat(ids(from + "&" + to)).containsExactly(FIRST, SECOND);
        assertThat(ids(to)).containsExactly(FIRST, SECOND);
        assertThat(ids("entityId=" + ENTITY + "&from=2001-01-03T00:00:00Z")).containsExactly(BROKEN);
        assertThat(ids(from + "&to=2001-01-01T00:00:00Z")).isEmpty();
        call("GET", PATH + "?from=2001-01-03T00:00:00Z&" + to, null, 422);
    }

    @Test
    void listAndDetailUseTheSameSafeProjectionEvenForDamagedHistory() throws Exception {
        long before = jdbc.queryForObject("SELECT count(*) FROM audit_log", Long.class);
        var records = objects(list("entityId=" + ENTITY).get("content"));
        for (var row : records) {
            assertThat(call("GET", PATH + "/" + row.get("id"), null, 200)).isEqualTo(row);
        }
        assertThat(records.get(0)).containsEntry("occurredAt", "2001-01-01T00:00:00Z")
            .containsEntry("beforeData", map("status", "DRAFT", "version", 0))
            .containsEntry("afterData", map("status", "CANCELLED", "version", 1, "auditReason", "Nhập sai thông tin"));
        assertThat(records.get(1)).containsEntry("actorId", null).containsEntry("afterData", null);
        assertThat(records.get(2)).containsEntry("beforeData", null).containsEntry("afterData", map(
            "request", map("roleIds", List.of(ENTITY.toString())),
            "result", map("status", "ACTIVE", "items", List.of(map("status", "PAID")))));
        assertThat(records.get(3)).containsEntry("beforeData", null)
            .containsEntry("afterData", map("status", "SUCCEEDED"));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM audit_log", Long.class)).isEqualTo(before);
    }

    @ParameterizedTest
    @ValueSource(strings = {"page=-1", "size=0", "size=101", "sort=beforeData,desc", "sort=afterData,asc",
        "sort=databaseUser,asc", "sort=action,other", "action=%20", "entityType=", "actorId=bad", "entityId=1",
        "from=2001-01-01", "to=invalid", "requestId=", "page=0&page=1", "other=1"})
    void rejectsInvalidQuery(String query) throws Exception {
        call("GET", PATH + "?" + query, null, 400);
    }

    @Test
    void validatesDetailAndRequestIdLength() throws Exception {
        call("GET", PATH + "/bad-id", null, 400);
        call("GET", PATH + "/" + FIRST + "?size=1", null, 400);
        call("GET", PATH + "/" + UUID.randomUUID(), null, 404);
        call("GET", PATH + "?requestId=" + "a".repeat(81), null, 400);
    }

    @ParameterizedTest
    @ValueSource(strings = {"POST", "PUT", "PATCH", "DELETE"})
    void noWriteMethods(String method) throws Exception {
        for (String path : List.of(PATH, PATH + "/" + FIRST)) {
            assertThat(call(method, path, null, 405)).containsEntry("code", "METHOD_NOT_ALLOWED");
        }
    }
}
