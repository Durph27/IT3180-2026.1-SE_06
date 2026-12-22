package com.bluemoon.backend;

import com.bluemoon.backend.api.*;
import com.bluemoon.backend.repository.DomainStore;
import java.net.URI;
import java.net.http.*;
import java.time.*;
import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import static org.assertj.core.api.Assertions.*;
import static com.bluemoon.backend.api.Values.*;

/** Utility bill import (UC-44), billing imported bills (UC-45) and provider reconciliation (UC-46). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
    "spring.datasource.url=jdbc:h2:mem:utility_bill_test;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa", "spring.datasource.password=",
    "app.bootstrap.password=Utility-test-password!",
    "logging.level.root=WARN"
})
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class UtilityBillTests {
    @LocalServerPort int port;
    @Autowired Contract contract;
    @Autowired DomainStore db;
    private final HttpClient client = HttpClient.newHttpClient();
    private String admin;
    private final Map<String, String> roleIds = new HashMap<>();

    record Reply(int status, Map<String, Object> body) {}
    record Home(String household, String apartment, String occupancy) {}

    String unique() { return UUID.randomUUID().toString().substring(0, 8); }
    String id(Map<String, Object> value) { return text(value, "id"); }
    String start() { return today().minusMonths(1).toString(); }

    @BeforeAll void setup() throws Exception {
        db.jdbc().update("INSERT INTO role_permission SELECT r.id,p.id FROM app_role r CROSS JOIN app_permission p WHERE r.code='ADMIN'"
            + " AND NOT EXISTS (SELECT 1 FROM role_permission rp WHERE rp.role_id=r.id AND rp.permission_id=p.id)");
        admin = login("admin", "Utility-test-password!");
        for (var role : objects(call("GET", "/roles?size=100", null, admin, null).body().get("content"))) roleIds.put(text(role, "code"), id(role));
    }

    @BeforeEach void cleanDatabase() {
        db.jdbc().execute("SET REFERENTIAL_INTEGRITY FALSE");
        for (String table : List.of("reconciliation_item", "reconciliation", "receipt", "payment_allocation", "payment",
                "invoice_line", "invoice", "utility_bill", "service_subscription", "provider", "fee_rate", "fee_type",
                "vehicle", "household_member", "household_apartment", "household", "apartment", "building", "resident",
                "billing_period", "command_result"))
            db.jdbc().execute("TRUNCATE TABLE " + table);
        db.jdbc().execute("SET REFERENTIAL_INTEGRITY TRUE");
    }

    String login(String username, String password) throws Exception {
        var reply = call("POST", "/auth/login", map("username", username, "password", password), null, null);
        assertThat(reply.status()).as(reply.body().toString()).isEqualTo(200);
        return text(reply.body(), "accessToken");
    }

    Reply call(String method, String path, Object body, String token, String command) throws Exception {
        var request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api" + path)).header("Content-Type", "application/json");
        if (token != null) request.header("Authorization", "Bearer " + token);
        if (command != null) request.header("Idempotency-Key", command);
        request.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(contract.json.writeValueAsString(body)));
        var response = client.send(request.build(), HttpResponse.BodyHandlers.ofByteArray());
        Object parsed = response.body().length == 0 ? Map.of() : contract.json.readValue(response.body(), Object.class);
        return new Reply(response.statusCode(), parsed instanceof List<?> ? map("items", parsed) : object(parsed));
    }

    Map<String, Object> create(String path, Map<String, Object> body) throws Exception {
        var reply = call("POST", path, body, admin, path.startsWith("/utility-bills") || path.equals("/payments") ? unique() : null);
        assertThat(reply.status()).as(path + ": " + reply.body()).isEqualTo(201);
        return reply.body();
    }

    Home home() throws Exception {
        var building = create("/buildings", map("code", unique(), "name", "BlueMoon", "address", "Hà Nội"));
        var apartment = create("/apartments", map("buildingId", id(building), "code", unique(), "floorNo", 2, "areaM2", "80.00"));
        var household = create("/households", map("code", unique()));
        var occupancy = create("/occupancies", map("householdId", id(household), "apartmentId", id(apartment), "validFrom", start()));
        return new Home(id(household), id(apartment), id(occupancy));
    }

    Map<String, Object> provider(String serviceType) throws Exception {
        return create("/providers", map("code", "P" + unique(), "name", "Nhà cung cấp " + serviceType, "serviceType", serviceType));
    }

    Map<String, Object> subscription(Home home, Map<String, Object> provider, String code) throws Exception {
        return create("/service-subscriptions", map("occupancyId", home.occupancy(), "providerId", id(provider), "customerCode", code, "validFrom", start()));
    }

    Map<String, Object> period() throws Exception {
        return create("/billing-periods", map("code", unique(), "startDate", start(), "endDate", today().toString(),
                "snapshotDate", today().toString(), "dueDate", today().plusDays(7).toString()));
    }

    Map<String, Object> bill(Map<String, Object> subscription, Map<String, Object> period, String no, String amount) {
        return map("subscriptionId", id(subscription), "periodId", id(period), "providerBillNo", no, "amount", amount);
    }

    Reply importBills(Object... bills) throws Exception {
        return call("POST", "/utility-bills/import", map("bills", List.of(bills)), admin, unique());
    }

    Map<String, Object> user(String role, String residentId) throws Exception {
        var user = create("/users", map("username", "u" + unique(), "displayName", "Test " + role, "password", "User-test-password!", "residentId", residentId));
        assertThat(call("PUT", "/users/" + id(user) + "/roles", map("roleIds", List.of(roleIds.get(role))), admin, null).status()).isEqualTo(200);
        return user;
    }

    @Test void importIsAllOrNothingAndReportsEveryFailingRow() throws Exception {
        Home home = home();
        var evn = provider("ELECTRICITY");
        var sub = subscription(home, evn, "PD0100");
        var period = period();
        var good = bill(sub, period, "HD-1", "452300.00");

        var rejected = importBills(good, bill(sub, period, "HD-2", "1000.50"), map("subscriptionId", UUID.randomUUID().toString(),
                "periodId", id(period), "providerBillNo", "HD-3", "amount", "1.00"), bill(sub, period, "HD-1", "452300.00"));
        assertThat(rejected.status()).isEqualTo(422);
        assertThat(objects(rejected.body().get("details"))).extracting(d -> d.get("field"))
                .containsExactly("bills[1].amount", "bills[2].subscriptionId", "bills[3].providerBillNo");
        assertThat(text(objects(rejected.body().get("details")).get(2), "message")).contains("trùng với dòng 1");
        assertThat(db.all("UtilityBill")).isEmpty();

        String key = unique();
        var batch = map("bills", List.of(good, bill(sub, period, "HD-2", "118000.00")));
        var first = call("POST", "/utility-bills/import", batch, admin, key);
        assertThat(first.status()).as(first.body().toString()).isEqualTo(200);
        assertThat(first.body()).containsEntry("createdCount", 2).containsEntry("duplicateCount", 0);
        assertThat(call("POST", "/utility-bills/import", batch, admin, key).body()).isEqualTo(first.body());
        assertThat(call("POST", "/utility-bills/import", batch, admin, null).status()).isEqualTo(400);

        // The same file again only reports duplicates; one changed amount rejects the whole batch.
        var again = importBills(good, bill(sub, period, "HD-2", "118000.00"));
        assertThat(again.body()).containsEntry("createdCount", 0).containsEntry("duplicateCount", 2);
        var changed = importBills(bill(sub, period, "HD-3", "5000.00"), bill(sub, period, "HD-1", "452400.00"));
        assertThat(changed.status()).isEqualTo(409);
        assertThat(text(objects(changed.body().get("details")).getFirst(), "field")).isEqualTo("bills[1].amount");
        assertThat(db.all("UtilityBill")).hasSize(2);

        var single = call("POST", "/utility-bills", bill(sub, period, "HD-9", "1000.00"), admin, unique());
        assertThat(single.status()).isEqualTo(201);
        assertThat(single.body().get("sourceHash").toString()).hasSize(64);
        assertThat(call("GET", "/utility-bills?providerId=" + id(evn), null, admin, null).body().get("totalElements")).isEqualTo(3);
        assertThat(call("GET", "/utility-bills?providerId=" + id(provider("WATER")), null, admin, null).body().get("totalElements")).isEqualTo(0);
    }

    @Test void customerCodesFollowTheOccupancyAndCannotOverlap() throws Exception {
        Home home = home(), other = home();
        var evn = provider("ELECTRICITY");
        var sub = subscription(home, evn, "PD 0100");
        var clash = call("POST", "/service-subscriptions", map("occupancyId", other.occupancy(), "providerId", id(evn), "customerCode", "pd0100", "validFrom", start()), admin, null);
        assertThat(clash.status()).isEqualTo(422);
        assertThat(text(clash.body(), "message")).contains("PD 0100");
        assertThat(call("GET", "/service-subscriptions?customerCode=PD0100", null, admin, null).body().get("totalElements")).isEqualTo(1);
        var early = call("POST", "/service-subscriptions", map("occupancyId", other.occupancy(), "providerId", id(evn), "customerCode", "X1", "validFrom", today().minusYears(1).toString()), admin, null);
        assertThat(early.status()).isEqualTo(422);

        // A code ending before the snapshot cannot take bills; once billed it cannot end before that snapshot.
        var period = period();
        assertThat(importBills(bill(sub, period, "HD-1", "1000.00")).status()).isEqualTo(200);
        assertThat(call("PATCH", "/service-subscriptions/" + id(sub), map("validTo", today().toString()), admin, null).status()).isEqualTo(422);
        var ended = subscription(other, evn, "PD0200");
        assertThat(call("PATCH", "/service-subscriptions/" + id(ended), map("validTo", today().toString()), admin, null).status()).isEqualTo(200);
        var late = importBills(bill(ended, period, "HD-2", "1000.00"));
        assertThat(late.status()).isEqualTo(422);
        assertThat(text(objects(late.body().get("details")).getFirst(), "message")).contains("không hiệu lực");

        // Leaving the apartment ends its customer codes the same day, but not before a month they were billed in.
        var tooEarly = call("POST", "/occupancies/" + home.occupancy() + "/end", map("validTo", today().toString()), admin, null);
        assertThat(tooEarly.status()).isEqualTo(422);
        assertThat(text(tooEarly.body(), "message")).contains("đã có hóa đơn tháng");
        String leave = today().plusDays(10).toString();
        var left = call("POST", "/occupancies/" + home.occupancy() + "/end", map("validTo", leave), admin, null);
        assertThat(left.status()).as(left.body().toString()).isEqualTo(200);
        assertThat(db.get("ServiceSubscription", id(sub)).get("validTo").toString()).isEqualTo(leave);
    }

    @Test void importedBillsAreBilledOnceAndReconciledWithTheProvider() throws Exception {
        Home home = home();
        var evn = provider("ELECTRICITY");
        var water = provider("WATER");
        var power = subscription(home, evn, "PD0100");
        var tap = subscription(home, water, "NS-0100");
        var period = period();
        assertThat(call("POST", "/reconciliations", map("providerId", id(evn), "periodId", id(period)), admin, null).status()).isEqualTo(422);
        assertThat(importBills(bill(power, period, "0001234", "452300.00"), bill(tap, period, "N-778", "118000.00")).status()).isEqualTo(200);

        var generated = call("POST", "/billing-periods/" + id(period) + "/generate-invoices", null, admin, unique());
        assertThat(generated.status()).as(generated.body().toString()).isEqualTo(200);
        var invoice = objects(generated.body().get("invoices")).getFirst();
        var lines = objects(invoice.get("lines"));
        assertThat(lines).extracting(l -> l.get("amount")).containsExactlyInAnyOrder("452300.00", "118000.00");
        assertThat(lines).allMatch(l -> l.get("utilityBillId") != null && l.get("rateId") == null && "1.000".equals(l.get("quantity")));
        var powerLine = lines.stream().filter(l -> "452300.00".equals(l.get("amount"))).findFirst().orElseThrow();
        assertThat(text(powerLine, "description")).isEqualTo("Tiền điện – Nhà cung cấp ELECTRICITY – HĐ 0001234");
        var powerFee = db.get("FeeType", powerLine.get("feeTypeId"));
        assertThat(powerFee).containsEntry("code", "THU_HO_DIEN").containsEntry("basis", "ACTUAL");

        // Generating again adds nothing; the snapshot is pinned once bills are in.
        var again = call("POST", "/billing-periods/" + id(period) + "/generate-invoices", null, admin, unique());
        assertThat(objects(objects(again.body().get("invoices")).getFirst().get("lines"))).hasSize(2);
        assertThat(call("PATCH", "/billing-periods/" + id(period), map("snapshotDate", today().minusDays(1).toString()), admin, null).status()).isEqualTo(422);

        assertThat(call("POST", "/billing-periods/" + id(period) + "/issue", null, admin, unique()).status()).isEqualTo(200);
        var afterIssue = importBills(bill(power, period, "0009999", "1000.00"));
        assertThat(afterIssue.status()).isEqualTo(422);
        assertThat(text(objects(afterIssue.body().get("details")).getFirst(), "message")).contains("đã phát hành");

        var paid = create("/payments", map("householdId", home.household(), "channel", "CASH", "amount", "200000.00",
                "paidAt", Instant.now().minusSeconds(5).toString(), "allocations", List.of(map("invoiceLineId", id(powerLine), "amount", "200000.00"))));

        var created = call("POST", "/reconciliations", map("providerId", id(evn), "periodId", id(period)), admin, null);
        assertThat(created.status()).as(created.body().toString()).isEqualTo(201);
        String reconciliation = id(created.body());
        var items = objects(created.body().get("items"));
        assertThat(items).hasSize(1);
        var item = items.getFirst();
        assertThat(item).containsEntry("billedAmount", "452300.00").containsEntry("collectedAmount", "200000.00").containsEntry("remittedAmount", "0.00");
        assertThat(call("POST", "/reconciliations", map("providerId", id(evn), "periodId", id(period)), admin, null).status()).isEqualTo(409);

        String itemPath = "/reconciliations/" + reconciliation + "/items/" + id(item);
        assertThat(call("PATCH", itemPath, map("remittedAmount", "250000.00"), admin, null).status()).isEqualTo(422);
        var remitted = call("PATCH", itemPath, map("remittedAmount", "200000.00", "note", "Chuyển khoản 20/12"), admin, null);
        assertThat(remitted.status()).as(remitted.body().toString()).isEqualTo(200);
        assertThat(remitted.body()).containsEntry("remittedAmount", "200000.00").containsEntry("note", "Chuyển khoản 20/12");

        // A draft follows new payments; confirming freezes the figures and the payments behind them.
        create("/payments", map("householdId", home.household(), "channel", "CASH", "amount", "100000.00",
                "paidAt", Instant.now().minusSeconds(4).toString(), "allocations", List.of(map("invoiceLineId", id(powerLine), "amount", "100000.00"))));
        assertThat(objects(call("GET", "/reconciliations/" + reconciliation, null, admin, null).body().get("items")).getFirst())
                .containsEntry("collectedAmount", "300000.00");
        // One action records that everything collected so far went to the provider.
        var settled = call("POST", "/reconciliations/" + reconciliation + "/remit-collected", null, admin, unique());
        assertThat(settled.status()).as(settled.body().toString()).isEqualTo(200);
        assertThat(objects(settled.body().get("items")).getFirst()).containsEntry("collectedAmount", "300000.00").containsEntry("remittedAmount", "300000.00");
        var confirmed = call("POST", "/reconciliations/" + reconciliation + "/confirm", null, admin, unique());
        assertThat(confirmed.status()).as(confirmed.body().toString()).isEqualTo(200);
        assertThat(confirmed.body()).containsEntry("status", "CONFIRMED");
        assertThat(call("PATCH", itemPath, map("remittedAmount", "300000.00"), admin, null).status()).isEqualTo(409);
        assertThat(call("POST", "/payments/" + id(paid) + "/void", map("reason", "Nhập sai"), admin, unique()).status()).isEqualTo(409);

        create("/payments", map("householdId", home.household(), "channel", "CASH", "amount", "152300.00",
                "paidAt", Instant.now().minusSeconds(3).toString(), "allocations", List.of(map("invoiceLineId", id(powerLine), "amount", "152300.00"))));
        assertThat(objects(call("GET", "/reconciliations/" + reconciliation, null, admin, null).body().get("items")).getFirst())
                .containsEntry("collectedAmount", "300000.00");
        assertThat(call("GET", "/reconciliations?status=CONFIRMED&providerId=" + id(evn), null, admin, null).body().get("totalElements")).isEqualTo(1);
    }

    @Test void residentsSeeOnlyTheirHouseholdBillsAndBoardOnlyReads() throws Exception {
        Home mine = home(), other = home();
        var person = create("/residents", map("fullName", "Nguyễn Văn " + unique(), "birthDate", "1990-01-01", "gender", "MALE", "identityNo", unique()));
        create("/households/" + mine.household() + "/members", map("residentId", id(person), "relationship", "HEAD", "isHead", true, "validFrom", start()));
        var evn = provider("ELECTRICITY");
        var own = subscription(mine, evn, "PD0100");
        var foreign = subscription(other, evn, "PD0200");
        var period = period();
        var bills = objects(importBills(bill(own, period, "A", "1000.00"), bill(foreign, period, "B", "2000.00")).body().get("bills"));

        String resident = login(text(user("RESIDENT", id(person)), "username"), "User-test-password!");
        var visible = call("GET", "/utility-bills", null, resident, null);
        assertThat(objects(visible.body().get("content"))).extracting(b -> b.get("providerBillNo")).containsExactly("A");
        assertThat(call("GET", "/utility-bills/" + id(bills.get(1)), null, resident, null).status()).isEqualTo(404);
        assertThat(call("GET", "/service-subscriptions/" + id(foreign), null, resident, null).status()).isEqualTo(404);
        assertThat(call("GET", "/service-subscriptions", null, resident, null).body().get("totalElements")).isEqualTo(1);
        assertThat(call("GET", "/reconciliations", null, resident, null).status()).isEqualTo(403);
        assertThat(call("POST", "/utility-bills/import", map("bills", List.of(bill(own, period, "C", "1.00"))), resident, unique()).status()).isEqualTo(403);

        String manager = login(text(user("MANAGER", null), "username"), "User-test-password!");
        assertThat(call("GET", "/utility-bills", null, manager, null).body().get("totalElements")).isEqualTo(2);
        assertThat(call("POST", "/utility-bills/import", map("bills", List.of(bill(own, period, "C", "1.00"))), manager, unique()).status()).isEqualTo(403);
        String accountant = login(text(user("ACCOUNTANT", null), "username"), "User-test-password!");
        assertThat(call("POST", "/utility-bills/import", map("bills", List.of(bill(own, period, "C", "1.00"))), accountant, unique()).status()).isEqualTo(200);
    }
}
