package com.bluemoon.backend.service;

import com.bluemoon.backend.api.ApiException;
import com.bluemoon.backend.repository.DomainStore;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import org.springframework.stereotype.Service;

import static com.bluemoon.backend.api.Values.*;

@Service
public class ReportService {
    private static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final List<String> CHANNELS = List.of("CASH", "BANK_TRANSFER", "QR", "EWALLET");
    private static final int MAX_EXPORT_ROWS = 10_000;

    private final DomainStore db;
    private final ResourceViews views;

    public ReportService(DomainStore db, ResourceViews views) {
        this.db = db;
        this.views = views;
    }

    public Map<String, Object> revenue(LocalDate from, LocalDate to) {
        validateRange(from, to);
        Instant startInclusive = from.atStartOfDay(VN_ZONE).toInstant();
        Instant endExclusive = to.plusDays(1).atStartOfDay(VN_ZONE).toInstant();

        Map<String, BigDecimal> totalsByChannel = new LinkedHashMap<>();
        for (String ch : CHANNELS) {
            totalsByChannel.put(ch, BigDecimal.ZERO);
        }
        BigDecimal total = BigDecimal.ZERO;

        for (var payment : db.all("Payment")) {
            if (!"POSTED".equals(payment.get("status"))) continue;
            Instant paidAt = Instant.parse(text(payment, "paidAt"));
            if (paidAt.isBefore(startInclusive) || !paidAt.isBefore(endExclusive)) continue;
            BigDecimal amount = decimal(payment.get("amount"));
            String channel = text(payment, "channel");
            totalsByChannel.merge(channel, amount, BigDecimal::add);
            total = total.add(amount);
        }

        List<Map<String, Object>> byChannel = new ArrayList<>();
        for (var entry : totalsByChannel.entrySet()) {
            byChannel.add(map("channel", entry.getKey(), "amount", money(entry.getValue())));
        }
        return map(
                "from", from.toString(),
                "to", to.toString(),
                "currency", "VND",
                "totalCollected", money(total),
                "byChannel", byChannel
        );
    }

    public Map<String, Object> debts(String periodId, String householdId, int page, int size, String sort) {
        List<Map<String, Object>> rows = computeDebts(periodId, householdId);
        sortRows(rows, sort == null || sort.isBlank() ? "outstandingAmount,desc" : sort,
                Set.of("householdId", "periodId", "billedAmount", "paidAmount", "outstandingAmount"),
                Set.of("billedAmount", "paidAmount", "outstandingAmount"));
        return paginate(rows, page, size);
    }

    public Map<String, Object> contributions(String campaignId, String householdId, int page, int size, String sort) {
        List<Map<String, Object>> rows = computeContributions(campaignId, householdId);
        sortRows(rows, sort == null || sort.isBlank() ? "paidAmount,desc" : sort,
                Set.of("campaignId", "householdId", "pledgedAmount", "paidAmount"),
                Set.of("pledgedAmount", "paidAmount"));
        return paginate(rows, page, size);
    }

    public Map<String, Object> collections(String providerId, String periodId, int page, int size, String sort) {
        List<Map<String, Object>> rows = computeCollections(providerId, periodId);
        sortRows(rows, sort == null || sort.isBlank() ? "billedAmount,desc" : sort,
                Set.of("providerId", "periodId", "billedAmount", "collectedAmount", "remittedAmount", "unremittedAmount"),
                Set.of("billedAmount", "collectedAmount", "remittedAmount", "unremittedAmount"));
        return paginate(rows, page, size);
    }

    public byte[] exportRevenueCsv(LocalDate from, LocalDate to) {
        validateRange(from, to);
        Instant startInclusive = from.atStartOfDay(VN_ZONE).toInstant();
        Instant endExclusive = to.plusDays(1).atStartOfDay(VN_ZONE).toInstant();

        Map<String, Map<String, Object>> households = byId("Household");
        List<List<String>> rows = new ArrayList<>();
        for (var payment : db.all("Payment")) {
            if (!"POSTED".equals(payment.get("status"))) continue;
            Instant paidAt = Instant.parse(text(payment, "paidAt"));
            if (paidAt.isBefore(startInclusive) || !paidAt.isBefore(endExclusive)) continue;
            var hh = households.get(text(payment, "householdId"));
            rows.add(List.of(
                    Objects.toString(payment.get("paymentNo"), ""),
                    hh == null ? "" : Objects.toString(hh.get("code"), ""),
                    Objects.toString(payment.get("channel"), ""),
                    Objects.toString(payment.get("amount"), "0.00"),
                    Objects.toString(payment.get("paidAt"), ""),
                    Objects.toString(payment.get("externalRef"), "")
            ));
        }
        return toCsv(List.of("So phieu thu", "Ma ho", "Kenh thanh toan", "So tien (VND)", "Thoi gian thu", "Ma tham chieu"), rows);
    }

    public byte[] exportDebtsCsv(String periodId, String householdId) {
        List<Map<String, Object>> debtRows = computeDebts(periodId, householdId);
        Map<String, Map<String, Object>> households = byId("Household");
        Map<String, Map<String, Object>> periods = byId("BillingPeriod");

        List<List<String>> rows = new ArrayList<>();
        for (var r : debtRows) {
            var hh = households.get(text(r, "householdId"));
            var period = periods.get(text(r, "periodId"));
            rows.add(List.of(
                    hh == null ? text(r, "householdId") : Objects.toString(hh.get("code"), ""),
                    period == null ? text(r, "periodId") : Objects.toString(period.get("code"), ""),
                    period == null ? "" : Objects.toString(period.get("dueDate"), ""),
                    text(r, "billedAmount"),
                    text(r, "paidAmount"),
                    text(r, "outstandingAmount")
            ));
        }
        return toCsv(List.of("Ma ho", "Ky thu", "Han nop", "Phai thu (VND)", "Da thu (VND)", "Con no (VND)"), rows);
    }

    public byte[] exportContributionsCsv(String campaignId, String householdId) {
        List<Map<String, Object>> contribRows = computeContributions(campaignId, householdId);
        Map<String, Map<String, Object>> campaigns = byId("ContributionCampaign");
        Map<String, Map<String, Object>> households = byId("Household");

        List<List<String>> rows = new ArrayList<>();
        for (var r : contribRows) {
            var campaign = campaigns.get(text(r, "campaignId"));
            var hh = households.get(text(r, "householdId"));
            rows.add(List.of(
                    campaign == null ? text(r, "campaignId") : Objects.toString(campaign.get("name"), ""),
                    hh == null ? text(r, "householdId") : Objects.toString(hh.get("code"), ""),
                    r.get("pledgedAmount") == null ? "" : text(r, "pledgedAmount"),
                    text(r, "paidAmount")
            ));
        }
        return toCsv(List.of("Chien dich dong gop", "Ma ho", "Cam ket (VND)", "Da dong gop (VND)"), rows);
    }

    public byte[] exportCollectionsCsv(String providerId, String periodId) {
        List<Map<String, Object>> colRows = computeCollections(providerId, periodId);
        Map<String, Map<String, Object>> providers = byId("Provider");
        Map<String, Map<String, Object>> periods = byId("BillingPeriod");

        List<List<String>> rows = new ArrayList<>();
        for (var r : colRows) {
            var provider = providers.get(text(r, "providerId"));
            var period = periods.get(text(r, "periodId"));
            rows.add(List.of(
                    provider == null ? text(r, "providerId") : Objects.toString(provider.get("name"), ""),
                    period == null ? text(r, "periodId") : Objects.toString(period.get("code"), ""),
                    text(r, "billedAmount"),
                    text(r, "collectedAmount"),
                    text(r, "remittedAmount"),
                    text(r, "unremittedAmount")
            ));
        }
        return toCsv(List.of("Nha cung cap", "Ky thu", "Hoa don (VND)", "Da thu ho (VND)", "Da chuyen tra (VND)", "Chua chuyen tra (VND)"), rows);
    }

    private List<Map<String, Object>> computeDebts(String periodId, String householdId) {
        Map<String, String> occupancyHousehold = new HashMap<>();
        for (var occ : db.all("HouseholdApartment")) {
            occupancyHousehold.put(text(occ, "id"), text(occ, "householdId"));
        }

        Map<String, List<Map<String, Object>>> linesByInvoice = new HashMap<>();
        for (var line : db.all("InvoiceLine")) {
            linesByInvoice.computeIfAbsent(text(line, "invoiceId"), k -> new ArrayList<>()).add(line);
        }

        Map<String, BigDecimal> paidByLine = postedAllocationsBy("invoiceLineId");
        Map<String, BigDecimal[]> agg = new LinkedHashMap<>();

        for (var invoice : db.all("Invoice")) {
            String status = text(invoice, "status");
            if (!Set.of("ISSUED", "PARTIALLY_PAID", "PAID").contains(status)) continue;
            String invPeriod = text(invoice, "periodId");
            String invHousehold = occupancyHousehold.get(text(invoice, "occupancyId"));
            if (invHousehold == null) continue;
            if (periodId != null && !periodId.equals(invPeriod)) continue;
            if (householdId != null && !householdId.equals(invHousehold)) continue;

            BigDecimal billed = BigDecimal.ZERO;
            BigDecimal paid = BigDecimal.ZERO;
            for (var line : linesByInvoice.getOrDefault(text(invoice, "id"), List.of())) {
                billed = billed.add(decimal(line.get("amount")));
                paid = paid.add(paidByLine.getOrDefault(text(line, "id"), BigDecimal.ZERO));
            }

            String key = invHousehold + "|" + invPeriod;
            BigDecimal[] tuple = agg.computeIfAbsent(key, k -> new BigDecimal[]{BigDecimal.ZERO, BigDecimal.ZERO});
            tuple[0] = tuple[0].add(billed);
            tuple[1] = tuple[1].add(paid);
        }

        List<Map<String, Object>> result = new ArrayList<>();
        for (var entry : agg.entrySet()) {
            BigDecimal billed = entry.getValue()[0];
            BigDecimal paid = entry.getValue()[1];
            BigDecimal outstanding = billed.subtract(paid);
            if (outstanding.signum() <= 0) continue;
            String[] parts = entry.getKey().split("\\|", 2);
            result.add(map(
                    "householdId", parts[0],
                    "periodId", parts[1],
                    "billedAmount", money(billed),
                    "paidAmount", money(paid),
                    "outstandingAmount", money(outstanding)
            ));
        }
        return result;
    }

    private List<Map<String, Object>> computeContributions(String campaignId, String householdId) {
        Map<String, BigDecimal> paidByContrib = postedAllocationsBy("contributionId");
        List<Map<String, Object>> result = new ArrayList<>();
        for (var c : db.all("Contribution")) {
            String cCamp = text(c, "campaignId");
            String cHh = text(c, "householdId");
            if (campaignId != null && !campaignId.equals(cCamp)) continue;
            if (householdId != null && !householdId.equals(cHh)) continue;
            BigDecimal paid = paidByContrib.getOrDefault(text(c, "id"), BigDecimal.ZERO);
            result.add(map(
                    "campaignId", cCamp,
                    "householdId", cHh,
                    "pledgedAmount", c.get("pledgedAmount") == null ? null : money(decimal(c.get("pledgedAmount"))),
                    "paidAmount", money(paid)
            ));
        }
        return result;
    }

    private List<Map<String, Object>> computeCollections(String providerId, String periodId) {
        Map<String, String> subProvider = new HashMap<>();
        for (var sub : db.all("ServiceSubscription")) {
            subProvider.put(text(sub, "id"), text(sub, "providerId"));
        }

        Map<String, BigDecimal> paidByLine = postedAllocationsBy("invoiceLineId");
        Map<String, BigDecimal> collectedByBill = new HashMap<>();
        for (var line : db.all("InvoiceLine")) {
            if (line.get("utilityBillId") == null) continue;
            BigDecimal paid = paidByLine.getOrDefault(text(line, "id"), BigDecimal.ZERO);
            collectedByBill.merge(text(line, "utilityBillId"), paid, BigDecimal::add);
        }

        Map<String, Boolean> confirmedRec = new HashMap<>();
        for (var rec : db.all("Reconciliation")) {
            confirmedRec.put(text(rec, "id"), "CONFIRMED".equals(rec.get("status")));
        }

        Map<String, BigDecimal> remittedByBill = new HashMap<>();
        for (var item : db.all("ReconciliationItem")) {
            if (!Boolean.TRUE.equals(confirmedRec.get(text(item, "reconciliationId")))) continue;
            remittedByBill.merge(text(item, "utilityBillId"), decimal(item.get("remittedAmount")), BigDecimal::add);
        }

        Map<String, BigDecimal[]> agg = new LinkedHashMap<>();
        for (var bill : db.all("UtilityBill")) {
            String bProvider = subProvider.get(text(bill, "subscriptionId"));
            String bPeriod = text(bill, "periodId");
            if (bProvider == null) continue;
            if (providerId != null && !providerId.equals(bProvider)) continue;
            if (periodId != null && !periodId.equals(bPeriod)) continue;

            String billId = text(bill, "id");
            BigDecimal billed = decimal(bill.get("amount"));
            BigDecimal collected = collectedByBill.getOrDefault(billId, BigDecimal.ZERO);
            BigDecimal remitted = remittedByBill.getOrDefault(billId, BigDecimal.ZERO);

            String key = bProvider + "|" + bPeriod;
            BigDecimal[] tuple = agg.computeIfAbsent(key, k -> new BigDecimal[]{BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO});
            tuple[0] = tuple[0].add(billed);
            tuple[1] = tuple[1].add(collected);
            tuple[2] = tuple[2].add(remitted);
        }

        List<Map<String, Object>> result = new ArrayList<>();
        for (var entry : agg.entrySet()) {
            String[] parts = entry.getKey().split("\\|", 2);
            BigDecimal billed = entry.getValue()[0];
            BigDecimal collected = entry.getValue()[1];
            BigDecimal remitted = entry.getValue()[2];
            BigDecimal unremitted = collected.subtract(remitted);
            if (unremitted.signum() < 0) unremitted = BigDecimal.ZERO;
            result.add(map(
                    "providerId", parts[0],
                    "periodId", parts[1],
                    "billedAmount", money(billed),
                    "collectedAmount", money(collected),
                    "remittedAmount", money(remitted),
                    "unremittedAmount", money(unremitted)
            ));
        }
        return result;
    }

    private Map<String, BigDecimal> postedAllocationsBy(String targetField) {
        Set<String> postedPayments = new HashSet<>();
        for (var p : db.all("Payment")) {
            if ("POSTED".equals(p.get("status"))) {
                postedPayments.add(text(p, "id"));
            }
        }
        Map<String, BigDecimal> sums = new HashMap<>();
        for (var alloc : db.all("PaymentAllocation")) {
            if (alloc.get(targetField) == null) continue;
            if (!postedPayments.contains(text(alloc, "paymentId"))) continue;
            sums.merge(text(alloc, targetField), decimal(alloc.get("amount")), BigDecimal::add);
        }
        return sums;
    }

    private Map<String, Map<String, Object>> byId(String model) {
        Map<String, Map<String, Object>> out = new HashMap<>();
        for (var row : db.all(model)) {
            out.put(text(row, "id"), row);
        }
        return out;
    }

    private void validateRange(LocalDate from, LocalDate to) {
        if (from == null || to == null) {
            throw ApiException.bad("Thiếu tham số from hoặc to.");
        }
        if (to.isBefore(from)) {
            throw ApiException.bad("Ngày kết thúc không được trước ngày bắt đầu.");
        }
        if (ChronoUnit.DAYS.between(from, to) > 366) {
            throw new ApiException(422, "INVALID_DATE_RANGE", "Khoảng thời gian báo cáo tối đa 366 ngày.");
        }
    }

    private void sortRows(List<Map<String, Object>> rows, String sortSpec, Set<String> allowedFields, Set<String> numericFields) {
        String[] parts = sortSpec.split(",", -1);
        if (parts.length != 2 || !allowedFields.contains(parts[0]) || !Set.of("asc", "desc").contains(parts[1])) {
            throw ApiException.bad("Tham số sort không hợp lệ.");
        }
        String field = parts[0];
        boolean desc = "desc".equals(parts[1]);
        boolean numeric = numericFields.contains(field);
        rows.sort((a, b) -> {
            Object va = a.get(field);
            Object vb = b.get(field);
            int cmp;
            if (va == null && vb == null) cmp = 0;
            else if (va == null) cmp = -1;
            else if (vb == null) cmp = 1;
            else if (numeric) cmp = decimal(va).compareTo(decimal(vb));
            else cmp = va.toString().compareTo(vb.toString());
            return desc ? -cmp : cmp;
        });
    }

    private Map<String, Object> paginate(List<Map<String, Object>> rows, int page, int size) {
        if (page < 0 || size < 1 || size > 500) {
            throw ApiException.bad("Tham số phân trang không hợp lệ.");
        }
        long offset = (long) page * size;
        var content = offset >= rows.size()
                ? List.of()
                : rows.subList((int) offset, (int) Math.min(offset + size, rows.size()));
        return map(
                "content", content,
                "page", page,
                "size", size,
                "totalElements", rows.size(),
                "totalPages", (rows.size() + size - 1) / size
        );
    }

    private byte[] toCsv(List<String> headers, List<List<String>> rows) {
        if (rows.size() > MAX_EXPORT_ROWS) {
            throw new ApiException(422, "EXPORT_TOO_LARGE", "Số dòng xuất vượt quá 10.000 dòng, vui lòng thu hẹp bộ lọc.");
        }
        StringBuilder sb = new StringBuilder("\uFEFF");
        appendCsvLine(sb, headers);
        for (var row : rows) {
            appendCsvLine(sb, row);
        }
        return sb.toString().getBytes(StandardCharsets.UTF_8);
    }

    private static void appendCsvLine(StringBuilder sb, List<String> cells) {
        for (int i = 0; i < cells.size(); i++) {
            if (i > 0) sb.append(',');
            sb.append(escapeCsvCell(cells.get(i)));
        }
        sb.append("\r\n");
    }

    private static String escapeCsvCell(String raw) {
        String value = raw == null ? "" : raw;
        String trimmed = value.stripLeading();
        if (!trimmed.isEmpty() && Set.of('=', '+', '-', '@').contains(trimmed.charAt(0))) {
            value = "'" + value;
        }
        if (value.contains(",") || value.contains("\"") || value.contains("\n") || value.contains("\r")) {
            return "\"" + value.replace("\"", "\"\"") + "\"";
        }
        return value;
    }
}
