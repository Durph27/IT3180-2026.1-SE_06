package com.bluemoon.backend;

import com.bluemoon.backend.service.AuditReasonSanitizer;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

class AuditReasonSanitizerTests {
    @Test
    void keepsReadableReasonsWithoutControlCharactersOrPersonalIdentifiers() {
        assertThat(AuditReasonSanitizer.sanitize("  Nhập\nsai\t số tiền  ")).isEqualTo("Nhập sai số tiền");
        assertThat(AuditReasonSanitizer.sanitize("CCCD 012345678901, SĐT +84 (912) 345-678, a@b.vn"))
            .isEqualTo("CCCD [REDACTED], SĐT [REDACTED], [REDACTED]");
    }

    @ParameterizedTest
    @ValueSource(strings = {"mật khẩu: abc", "to\u200Bken=xyz", "Bearer xyz", "API-Key: abc",
        "OTP123456", "https://example.test/private", "abc12345.abc12345.abc12345", "   "})
    void suppressesPotentialSecretsAndEmptyText(String reason) {
        assertThat(AuditReasonSanitizer.sanitize(reason)).isEqualTo("[REDACTED]");
    }
}
