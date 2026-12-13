package com.bluemoon.backend.service;

import java.util.*;
import java.util.regex.Pattern;
import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

@Component
public class AuditLogSanitizer {
    private static final JsonMapper JSON = JsonMapper.builder()
        .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS).build();
    private static final Set<String> IDS = Set.of(
        "id", "entityId", "actorId", "userId", "roleId", "permissionId", "paymentId", "intentId",
        "invoiceId", "invoiceLineId", "periodId", "feeTypeId", "ticketId", "campaignId", "contributionId",
        "roundId", "fundId", "reconciliationId", "providerId", "subscriptionId", "utilityBillId",
        "createdBy", "updatedBy", "approvedBy", "assignedTo", "requestedBy", "recordedBy", "uploadedBy");
    private static final Set<String> STATUSES = Set.of(
        "VACANT", "OCCUPIED", "INACTIVE", "ACTIVE", "LOCKED", "DISABLED", "PENDING", "APPROVED",
        "REJECTED", "CANCELLED", "DRAFT", "ISSUED", "CLOSED", "PARTIALLY_PAID", "PAID", "SUCCEEDED",
        "FAILED", "EXPIRED", "POSTED", "VOIDED", "CONFIRMED", "OPEN", "IN_PROGRESS", "RESOLVED",
        "RECEIVED", "PROCESSED", "DUPLICATE", "REVIEW_REQUIRED");
    private static final Set<String> CONTAINERS = Set.of(
        "request", "result", "details", "snapshot", "items", "lines", "allocations", "attachments",
        "roles", "permissions", "roleIds", "permissionIds");

    // Free text can contain names and amounts even after credential masking. Expose only
    // complete, recognizable cancellation phrases, never an unverified suffix.
    private static final Pattern SAFE_REASON = Pattern.compile(
        "(?iu)(?:hủy (?:do |vì )?)?(?:(?:nhập |ghi |ghi nhận |lập |tạo )?(?:sai|nhầm|trùng)"
        + "(?: thông tin| dữ liệu| số liệu| số tiền| giao dịch| chứng từ| hóa đơn| bảng kê| thanh toán)?"
        + "|sửa (?:chứng từ|ghi nhận|thông tin)|(?:giao dịch|hóa đơn|bảng kê) trùng)"
        + "(?: \\[REDACTED\\])?[.!]?");

    public Map<String, Object> snapshot(String raw) {
        if (raw == null || raw.isBlank()) return null;
        try {
            Object parsed = JSON.readValue(raw, Object.class);
            // Some historical GATEWAY_SETTLE rows contain a JSON-encoded string.
            if (parsed instanceof String encoded) parsed = JSON.readValue(encoded, Object.class);
            return parsed instanceof Map<?, ?> fields ? filter(fields, 0) : null;
        } catch (JacksonException e) {
            // Never log raw JSON or the parser message, which may contain part of the snapshot.
            return null;
        }
    }

    private Map<String, Object> filter(Map<?, ?> fields, int depth) {
        var safe = new LinkedHashMap<String, Object>();
        for (var entry : fields.entrySet()) {
            String key = entry.getKey().toString();
            Object value = entry.getValue();
            if (IDS.contains(key) && validId(value)) {
                safe.put(key, value);
            } else if (Set.of("status", "newStatus", "processingStatus").contains(key)
                    && value instanceof String status && STATUSES.contains(status)) {
                safe.put(key, status);
            } else if (key.equals("version") && (value instanceof Integer || value instanceof Long)
                    && ((Number) value).longValue() >= 0) {
                safe.put(key, value);
            } else if ((key.equals("auditReason") || key.equals("reason")) && value instanceof String reason) {
                String cleaned = AuditReasonSanitizer.sanitize(reason);
                safe.put(key, SAFE_REASON.matcher(cleaned).matches() ? cleaned : "[REDACTED]");
            } else if (depth < 12 && CONTAINERS.contains(key)) {
                if (value instanceof Map<?, ?> child) {
                    safe.put(key, filter(child, depth + 1));
                } else if (value instanceof List<?> items) {
                    var children = new ArrayList<>();
                    for (Object item : items) {
                        if (item instanceof Map<?, ?> child) {
                            var filtered = filter(child, depth + 1);
                            if (!filtered.isEmpty()) children.add(filtered);
                        } else if ((key.equals("roleIds") || key.equals("permissionIds")) && validId(item)) {
                            children.add(item);
                        }
                    }
                    safe.put(key, children);
                }
            }
        }
        return safe;
    }

    private boolean validId(Object value) {
        if (!(value instanceof String id) || id.length() != 36) return false;
        try {
            return UUID.fromString(id).toString().equalsIgnoreCase(id);
        } catch (IllegalArgumentException e) {
            return false;
        }
    }
}
