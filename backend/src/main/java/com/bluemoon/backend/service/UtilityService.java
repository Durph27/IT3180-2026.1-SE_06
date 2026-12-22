package com.bluemoon.backend.service;

import com.bluemoon.backend.api.*;
import com.bluemoon.backend.repository.DomainStore;
import com.bluemoon.backend.security.Actor;
import com.bluemoon.backend.security.IdentityService;

import java.math.BigDecimal;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;

import org.springframework.stereotype.Service;

import static com.bluemoon.backend.api.ApiException.*;
import static com.bluemoon.backend.api.Values.*;

/**
 * Pass-through utility services (UC-44, UC-46): providers, the customer codes that tie a provider's
 * bills to an apartment, bill import and settlement with the provider. Imported bills are billed to
 * households by {@link BillingService} when it generates a period's invoices (UC-45).
 */
@Service
public class UtilityService {
    /** Server-managed ACTUAL fee types, one per service type, that imported bills are billed under. */
    public static final Map<String, String[]> UTILITY_FEES = Map.of(
            "ELECTRICITY", new String[]{"THU_HO_DIEN", "Tiền điện"},
            "WATER", new String[]{"THU_HO_NUOC", "Tiền nước"},
            "INTERNET", new String[]{"THU_HO_INTERNET", "Internet"},
            "OTHER", new String[]{"THU_HO_KHAC", "Dịch vụ thu hộ khác"});
    private static final DateTimeFormatter VN_DATE = DateTimeFormatter.ofPattern("dd/MM/yyyy");

    private final DomainStore db;
    private final ResourceViews views;

    public UtilityService(DomainStore db, ResourceViews views) {
        this.db = db;
        this.views = views;
    }

    public Object execute(String path, Map<String, String> ids, Map<String, Object> b, Actor actor) {
        String id = ids.get("id");
        if (path.startsWith("/providers")) return id == null ? createProvider(b) : db.update("Provider", id, b);
        if (path.startsWith("/service-subscriptions")) return id == null ? createSubscription(b) : updateSubscription(id, b);
        if (path.equals("/utility-bills/import")) return importBills(objects(b.get("bills")));
        if (path.startsWith("/utility-bills")) return importBill(b);
        if (id == null) return createReconciliation(b, actor);
        if (path.endsWith("/confirm")) return confirm(id, actor);
        if (path.endsWith("/remit-collected")) return remitCollected(id, actor);
        return updateItem(id, ids.get("itemId"), b);
    }

    // ---- Providers and customer codes ----

    private Map<String, Object> createProvider(Map<String, Object> b) {
        var values = new LinkedHashMap<>(b);
        String code = text(b, "code").toUpperCase(Locale.ROOT);
        rule(code.matches("[A-Z0-9_-]+"), "Mã nhà cung cấp chỉ gồm chữ không dấu, số, gạch ngang hoặc gạch dưới.");
        rule(db.where("Provider", "code", code).isEmpty(), "Mã nhà cung cấp " + code + " đã tồn tại.");
        values.put("code", code);
        values.putIfAbsent("contact", null);
        return db.insert("Provider", values);
    }

    /** Customer codes are compared without case or spaces: "pd 0100" and "PD0100" are one meter. */
    public static String customerKey(Object code) {
        return code == null ? "" : code.toString().replaceAll("\\s+", "").toUpperCase(Locale.ROOT);
    }

    private Map<String, Object> createSubscription(Map<String, Object> b) {
        var occupancy = db.get("HouseholdApartment", b.get("occupancyId"));
        rule(db.get("Household", occupancy.get("householdId")).get("closedAt") == null, "Hộ đã đóng, không đăng ký dịch vụ được.");
        db.get("Provider", b.get("providerId"));
        var values = new LinkedHashMap<>(b);
        values.put("customerCode", text(b, "customerCode").replaceAll("\\s+", " "));
        values.putIfAbsent("validTo", null);
        validateSubscription(values, occupancy, null);
        return db.insert("ServiceSubscription", values);
    }

    private Map<String, Object> updateSubscription(String id, Map<String, Object> b) {
        var current = db.get("ServiceSubscription", id);
        var merged = new LinkedHashMap<>(current);
        merged.putAll(b);
        validateSubscription(merged, db.get("HouseholdApartment", current.get("occupancyId")), id);
        // Imported bills stay tied to this code, so it must still be valid on each of their snapshot dates.
        LocalDate to = date(merged, "validTo");
        for (var bill : db.where("UtilityBill", "subscriptionId", id)) {
            var period = db.get("BillingPeriod", bill.get("periodId"));
            rule(to == null || to.isAfter(date(period, "snapshotDate")), "Mã khách hàng đã có hóa đơn ở kỳ chốt ngày " + vn(date(period, "snapshotDate")) + "; ngày kết thúc phải sau ngày đó.");
        }
        return db.update("ServiceSubscription", id, b);
    }

    private void validateSubscription(Map<String, Object> s, Map<String, Object> occupancy, String id) {
        LocalDate from = date(s, "validFrom"), to = date(s, "validTo");
        rule(to == null || to.isAfter(from), "Ngày kết thúc phải sau ngày bắt đầu.");
        LocalDate occupancyEnd = date(occupancy, "validTo");
        rule(!from.isBefore(date(occupancy, "validFrom")), "Mã khách hàng không được bắt đầu trước khi hộ vào ở căn này (" + vn(date(occupancy, "validFrom")) + ").");
        if (occupancyEnd != null)
            rule(from.isBefore(occupancyEnd) && to != null && !to.isAfter(occupancyEnd), "Hộ đã rời căn ngày " + vn(occupancyEnd) + "; mã khách hàng phải kết thúc không muộn hơn ngày đó.");
        String key = customerKey(s.get("customerCode"));
        for (var other : db.where("ServiceSubscription", "providerId", s.get("providerId"))) {
            if (Objects.equals(id, other.get("id")) || !key.equals(customerKey(other.get("customerCode")))) continue;
            rule(!overlap(from, to, date(other, "validFrom"), date(other, "validTo")),
                    "Mã khách hàng " + other.get("customerCode") + " đang được dùng trong khoảng thời gian này.");
        }
    }

    // ---- Bill import ----

    private Map<String, Object> importBill(Map<String, Object> b) {
        return objects(importAll(List.of(b), "").get("bills")).getFirst();
    }

    private Map<String, Object> importBills(List<Map<String, Object>> bills) {
        return importAll(bills, "bills");
    }

    /**
     * Imports every bill or none. Each row is checked on its own and all problems come back together,
     * one detail per field ("bills[3].subscriptionId"), so the uploader can fix the file in one pass.
     * A bill already imported with the same content counts as a duplicate; the same bill number with
     * another amount is a conflict (409), since a bill may already be on an invoice.
     */
    private Map<String, Object> importAll(List<Map<String, Object>> bills, String list) {
        var problems = new ArrayList<Map<String, Object>>();
        boolean conflict = false, invalid = false;
        var seen = new HashMap<String, Integer>();
        var plan = new ArrayList<Object>();
        for (int i = 0; i < bills.size(); i++) {
            var bill = bills.get(i);
            String prefix = list.isEmpty() ? "" : list + "[" + i + "].";
            int before = problems.size();
            var sub = find("ServiceSubscription", bill.get("subscriptionId"));
            var period = find("BillingPeriod", bill.get("periodId"));
            BigDecimal amount = decimal(bill.get("amount"));
            String billNo = text(bill, "providerBillNo");
            if (sub == null) problems.add(problem(prefix + "subscriptionId", "Không tìm thấy mã khách hàng."));
            if (period == null) problems.add(problem(prefix + "periodId", "Không tìm thấy kỳ thu."));
            if (amount.stripTrailingZeros().scale() > 0) problems.add(problem(prefix + "amount", "Số tiền phải là đồng nguyên."));
            if (sub != null && period != null) {
                LocalDate at = date(period, "snapshotDate");
                if (!"DRAFT".equals(period.get("status")))
                    problems.add(problem(prefix + "periodId", "Kỳ thu đã phát hành; chỉ nhập hóa đơn vào kỳ còn nháp."));
                if (!active(sub, at))
                    problems.add(problem(prefix + "subscriptionId", "Mã khách hàng " + sub.get("customerCode") + " không hiệu lực tại ngày chốt " + vn(at) + "."));
                else {
                    var occupancy = db.get("HouseholdApartment", sub.get("occupancyId"));
                    if (!active(occupancy, at) || db.get("Household", occupancy.get("householdId")).get("closedAt") != null)
                        problems.add(problem(prefix + "subscriptionId", "Căn của mã khách hàng " + sub.get("customerCode") + " không có hộ ở tại ngày chốt " + vn(at) + "."));
                }
            }
            if (problems.size() > before) {
                invalid = true;
                plan.add(null);
                continue;
            }
            String identity = sub.get("id") + "|" + period.get("id") + "|" + billNo;
            Integer first = seen.putIfAbsent(identity, i);
            if (first != null) {
                problems.add(problem(prefix + "providerBillNo", "Hóa đơn số " + billNo + " trùng với dòng " + (first + 1) + " trong lô."));
                invalid = true;
                plan.add(null);
                continue;
            }
            String hash = IdentityService.sha256(identity + "|" + money(amount));
            var existing = db.query("UtilityBill", " WHERE subscription_id=? AND period_id=? AND provider_bill_no=?",
                    UUID.fromString(text(sub, "id")), UUID.fromString(text(period, "id")), billNo);
            if (!existing.isEmpty()) {
                var old = existing.getFirst();
                if (hash.equals(old.get("sourceHash"))) plan.add(old);
                else {
                    problems.add(problem(prefix + "amount", "Hóa đơn số " + billNo + " đã được nhập với số tiền " + vnd(decimal(old.get("amount"))) + "."));
                    conflict = true;
                    plan.add(null);
                }
                continue;
            }
            plan.add(map("subscriptionId", sub.get("id"), "periodId", period.get("id"), "providerBillNo", billNo,
                    "amount", money(amount), "sourceHash", hash));
        }
        if (!problems.isEmpty()) {
            String message = bills.size() == 1 ? text(problems.getFirst(), "message")
                    : "Có " + problems.size() + " lỗi trong lô; chưa hóa đơn nào được nhập.";
            if (invalid) throw new ApiException(422, "BUSINESS_RULE_VIOLATION", message, problems);
            if (conflict) throw new ApiException(409, "DUPLICATE_RESOURCE", message, problems);
        }
        int created = 0, duplicates = 0;
        var result = new ArrayList<Map<String, Object>>();
        String now = Instant.now().toString();
        for (var entry : plan) {
            var row = object(entry);
            if (row.containsKey("id")) {
                duplicates++;
                result.add(row);
                continue;
            }
            var values = new LinkedHashMap<>(row);
            values.put("importedAt", now);
            result.add(db.insert("UtilityBill", values));
            created++;
        }
        return map("createdCount", created, "duplicateCount", duplicates, "bills", result);
    }

    /** The fee type a bill from this kind of provider is billed under, created on first use. */
    public Map<String, Object> utilityFeeType(String serviceType) {
        var fee = UTILITY_FEES.get(serviceType);
        var existing = db.where("FeeType", "code", fee[0]);
        if (existing.isEmpty())
            return db.insert("FeeType", map("code", fee[0], "name", fee[1], "basis", "ACTUAL", "mandatory", true, "active", true));
        var row = existing.getFirst();
        rule("ACTUAL".equals(row.get("basis")), "Mã phí " + fee[0] + " được dành cho thu hộ; hãy đổi mã của loại phí đang dùng nó.");
        return Boolean.TRUE.equals(row.get("active")) ? row : db.update("FeeType", row.get("id"), map("active", true));
    }

    // ---- Reconciliation ----

    private Map<String, Object> createReconciliation(Map<String, Object> b, Actor actor) {
        var provider = db.get("Provider", b.get("providerId"));
        var period = db.get("BillingPeriod", b.get("periodId"));
        rule(Set.of("ISSUED", "CLOSED").contains(text(period, "status")), "Kỳ thu chưa phát hành; chỉ đối soát sau khi đã gửi bảng kê cho cư dân.");
        if (!db.query("Reconciliation", " WHERE provider_id=? AND period_id=?", UUID.fromString(text(provider, "id")), UUID.fromString(text(period, "id"))).isEmpty())
            throw new ApiException(409, "DUPLICATE_RESOURCE", "Nhà cung cấp này đã có đối soát cho kỳ thu.");
        var bills = db.where("UtilityBill", "periodId", period.get("id")).stream()
                .filter(bill -> provider.get("id").equals(db.get("ServiceSubscription", bill.get("subscriptionId")).get("providerId")))
                .toList();
        rule(!bills.isEmpty(), "Kỳ thu chưa có hóa đơn nào của " + provider.get("name") + ".");
        var reconciliation = db.insert("Reconciliation", map("providerId", provider.get("id"), "periodId", period.get("id"),
                "createdBy", actor.id(), "createdAt", Instant.now().toString(), "status", "DRAFT"));
        for (var bill : bills)
            db.insert("ReconciliationItem", map("reconciliationId", reconciliation.get("id"), "utilityBillId", bill.get("id"),
                    "billedAmount", bill.get("amount"), "collectedAmount", money(views.utilityCollected(bill.get("id"))),
                    "remittedAmount", "0.00", "note", null));
        return views.decorate("Reconciliation", reconciliation, actor);
    }

    private Map<String, Object> updateItem(String id, String itemId, Map<String, Object> b) {
        var reconciliation = db.get("Reconciliation", id);
        var item = db.get("ReconciliationItem", itemId);
        if (!id.equals(item.get("reconciliationId"))) throw ApiException.missing();
        state("DRAFT".equals(reconciliation.get("status")));
        BigDecimal collected = views.utilityCollected(item.get("utilityBillId"));
        rule(decimal(b.get("remittedAmount")).compareTo(collected) <= 0, "Số đã chuyển không được vượt số đã thu (" + vnd(collected) + ").");
        var changes = new LinkedHashMap<String, Object>();
        changes.put("remittedAmount", money(decimal(b.get("remittedAmount"))));
        changes.put("collectedAmount", money(collected));
        if (b.containsKey("note")) changes.put("note", b.get("note") == null || text(b, "note").isEmpty() ? null : b.get("note"));
        return db.update("ReconciliationItem", itemId, changes);
    }

    /**
     * Records that everything residents have paid so far was passed on to the provider. Pressed again
     * after later payments, it brings the remitted figures up to the new collected ones.
     */
    private Map<String, Object> remitCollected(String id, Actor actor) {
        var reconciliation = db.get("Reconciliation", id);
        state("DRAFT".equals(reconciliation.get("status")));
        for (var item : db.where("ReconciliationItem", "reconciliationId", id)) {
            String collected = money(views.utilityCollected(item.get("utilityBillId")));
            db.update("ReconciliationItem", item.get("id"), map("collectedAmount", collected, "remittedAmount", collected));
        }
        return views.decorate("Reconciliation", reconciliation, actor);
    }

    /** Freezes the collected figures as of now; payments recorded later show as not yet remitted. */
    private Map<String, Object> confirm(String id, Actor actor) {
        var reconciliation = db.get("Reconciliation", id);
        state("DRAFT".equals(reconciliation.get("status")));
        for (var item : db.where("ReconciliationItem", "reconciliationId", id)) {
            BigDecimal collected = views.utilityCollected(item.get("utilityBillId"));
            var bill = db.get("UtilityBill", item.get("utilityBillId"));
            rule(decimal(item.get("remittedAmount")).compareTo(collected) <= 0,
                    "Hóa đơn số " + bill.get("providerBillNo") + ": số đã chuyển vượt số đã thu (" + vnd(collected) + ").");
            db.update("ReconciliationItem", item.get("id"), map("collectedAmount", money(collected)));
        }
        return views.decorate("Reconciliation", db.update("Reconciliation", id, map("status", "CONFIRMED")), actor);
    }

    // ---- Helpers ----

    private Map<String, Object> find(String model, Object id) {
        var rows = db.where(model, "id", id);
        return rows.isEmpty() ? null : rows.getFirst();
    }

    private static Map<String, Object> problem(String field, String message) {
        return map("field", field, "message", message);
    }

    private static String vn(LocalDate day) {
        return day.format(VN_DATE);
    }

    private static String vnd(BigDecimal value) {
        return String.format(Locale.ROOT, "%,d", value.longValue()).replace(',', '.') + " đ";
    }
}
