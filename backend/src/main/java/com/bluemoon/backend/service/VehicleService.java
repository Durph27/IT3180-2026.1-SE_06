package com.bluemoon.backend.service;

import com.bluemoon.backend.api.*;
import com.bluemoon.backend.repository.DomainStore;
import com.bluemoon.backend.security.Actor;

import java.time.LocalDate;
import java.util.*;

import org.springframework.stereotype.Service;

import static com.bluemoon.backend.api.ApiException.*;
import static com.bluemoon.backend.api.Values.*;

/**
 * Vehicles registered by a household for parking. Monthly parking fees are billed from these
 * registrations by {@link BillingService} at each billing period's snapshot date.
 */
@Service
public class VehicleService {
    private final DomainStore db;

    public VehicleService(DomainStore db) {
        this.db = db;
    }

    public Object execute(String path, Map<String, String> ids, Map<String, Object> b) {
        String id = ids.get("id");
        return id == null ? create(b) : update(id, b);
    }

    /** Display form: upper case with single spaces, e.g. "29a-123.45" becomes "29A-123.45". */
    public static String displayPlate(Object plate) {
        return plate.toString().trim().replaceAll("\\s+", " ").toUpperCase(Locale.ROOT);
    }

    /** Comparison key: letters and digits only, so "29A-123.45" and "29a12345" are the same plate. */
    public static String plateKey(Object plate) {
        return plate == null ? "" : plate.toString().replaceAll("[^\\p{L}\\p{N}]", "").toUpperCase(Locale.ROOT);
    }

    /** Whether the vehicle is parked (and therefore billed) on the given date. */
    public static boolean registeredAt(Map<String, Object> vehicle, LocalDate at) {
        return !date(vehicle, "registeredFrom").isAfter(at)
                && (date(vehicle, "registeredTo") == null || date(vehicle, "registeredTo").isAfter(at));
    }

    private Map<String, Object> create(Map<String, Object> b) {
        var household = db.get("Household", b.get("householdId"));
        rule(household.get("closedAt") == null, "Hộ đã đóng, không đăng ký thêm xe được.");
        var values = new LinkedHashMap<>(b);
        values.put("plateNo", plate(b.get("plateNo")));
        values.putIfAbsent("registeredTo", null);
        validate(values, null);
        return db.insert("Vehicle", values);
    }

    private Map<String, Object> update(String id, Map<String, Object> b) {
        var current = db.get("Vehicle", id);
        var changes = new LinkedHashMap<>(b);
        if (changes.containsKey("plateNo")) changes.put("plateNo", plate(changes.get("plateNo")));
        var billed = db.where("InvoiceLine", "vehicleId", id);
        if (changes.containsKey("vehicleType") && !Objects.equals(changes.get("vehicleType"), current.get("vehicleType")))
            rule(billed.isEmpty(), "Xe đã được tính phí nên không đổi loại xe được. Hãy cho xe ngừng gửi rồi đăng ký lại.");
        if (changes.containsKey("registeredTo") && changes.get("registeredTo") != null) {
            LocalDate end = LocalDate.parse(changes.get("registeredTo").toString());
            // Issued bills keep their parking line, so the vehicle must still be parked on their snapshot date.
            for (var line : billed) {
                var invoice = db.get("Invoice", line.get("invoiceId"));
                if ("DRAFT".equals(invoice.get("status")) || "CANCELLED".equals(invoice.get("status"))) continue;
                var period = db.get("BillingPeriod", invoice.get("periodId"));
                rule(date(period, "snapshotDate").isBefore(end), "Xe đã được tính phí ở đợt thu chốt ngày " + text(period, "snapshotDate") + "; ngày ngừng gửi phải sau ngày đó.");
            }
        }
        var merged = new LinkedHashMap<>(current);
        merged.putAll(changes);
        if (current.get("registeredTo") != null && merged.get("registeredTo") == null)
            rule(db.get("Household", current.get("householdId")).get("closedAt") == null, "Hộ đã đóng, không gửi lại xe được.");
        validate(merged, id);
        return db.update("Vehicle", id, changes);
    }

    private static String plate(Object raw) {
        String value = displayPlate(raw);
        rule(!plateKey(value).isEmpty(), "Biển số phải có chữ hoặc số.");
        return value;
    }

    private void validate(Map<String, Object> v, String id) {
        LocalDate from = date(v, "registeredFrom"), to = date(v, "registeredTo");
        rule(to == null || to.isAfter(from), "Ngày ngừng gửi phải sau ngày bắt đầu gửi.");
        String key = plateKey(v.get("plateNo"));
        for (var other : db.all("Vehicle")) {
            if (Objects.equals(id, other.get("id")) || !key.equals(plateKey(other.get("plateNo")))) continue;
            rule(!overlap(from, to, date(other, "registeredFrom"), date(other, "registeredTo")),
                    "Biển số " + other.get("plateNo") + " đang được đăng ký gửi trong khoảng thời gian này.");
        }
    }
}
