package com.bluemoon.backend;

import com.bluemoon.backend.service.AuditLogSanitizer;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

import static com.bluemoon.backend.api.Values.map;
import static org.assertj.core.api.Assertions.assertThat;

class AuditLogSanitizerTests {
    private final AuditLogSanitizer sanitizer = new AuditLogSanitizer();

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", "not JSON", "{", "null", "[]", "true", "123", "{\"status\":\"ACTIVE\"} {}"})
    void rejectsMalformedOrNonObjectSnapshots(String raw) {
        assertThat(sanitizer.snapshot(raw)).isNull();
    }

    @Test
    void filtersPrivateDataAndRejectsUnexpectedValuesEvenUnderAllowedKeys() {
        String snapshot = """
            {"status":"private", "id":"private", "userId":"1-2-3-4-5", "version":-1,
             "token":"private", "secret":"private", "phone":"private", "birthDate":"private",
             "address":"private", "loggedInUser":"private", "qrContent":"private", "amount":450000,
             "snapshot":{"status":"POSTED", "receiptNo":"private","accountNumber":"private"},
             "details":{"version":"private","newStatus":"OPEN","identityNo":"private"},
             "unreviewed":{"status":"PAID"}}
            """;
        assertThat(sanitizer.snapshot(snapshot)).isEqualTo(map(
            "snapshot", map("status", "POSTED"), "details", map("newStatus", "OPEN")));
    }

    @ParameterizedTest
    @ValueSource(strings = {"Sai số tiền 300.000", "Nhập sai Nguyễn Văn A", "Bí mật: abc",
        "Mã căn hộ P101", "Nhập sai số tiền ba triệu đồng", "Nhập sai, địa chỉ Hà Nội"})
    void hidesUnknownFreeTextAndAmounts(String reason) {
        String raw = "{\"auditReason\":\"" + reason + "\",\"request\":{\"reason\":\"" + reason + "\"}}";
        assertThat(sanitizer.snapshot(raw)).isEqualTo(map(
            "auditReason", "[REDACTED]", "request", map("reason", "[REDACTED]")));
    }

    @Test
    void preservesSafeCancellationReasonsAndRedactsPersonalNumbers() {
        assertThat(sanitizer.snapshot("{\"auditReason\":\"Sai số liệu 0912 345 678\"}"))
            .containsEntry("auditReason", "Sai số liệu [REDACTED]");
        assertThat(sanitizer.snapshot("{\"reason\":\"Sửa chứng từ\"}")).containsEntry("reason", "Sửa chứng từ");
    }
}
