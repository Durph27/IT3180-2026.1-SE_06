package com.bluemoon.backend.service;

import java.text.Normalizer;
import java.util.regex.Pattern;

public final class AuditReasonSanitizer {
    private static final String HIDDEN = "[REDACTED]";
    private static final Pattern CREDENTIAL = Pattern.compile(
        "(?iu)password|passwd|\\b(?:pwd|pass)\\b|mật\\s*khẩu|mat\\s*khau|token|secret|bí\\s*mật|api[ _-]*key|"
        + "authorization|bearer|chữ\\s*ký|signature|otp|https?://|[a-z0-9_-]{24,}|"
        + "[a-z0-9_-]{8,}\\.[a-z0-9_-]{8,}\\.[a-z0-9_-]{8,}");
    private static final Pattern EMAIL = Pattern.compile("[^\\s,;<>]+@[^\\s,;<>]+");
    private static final Pattern NUMBER = Pattern.compile("\\+?\\(?\\p{Nd}(?:[ .()/\\-]*\\p{Nd}){8,}");

    private AuditReasonSanitizer() { }

    public static String sanitize(String input) {
        if (input == null || input.length() > 1000) return HIDDEN;
        String value = Normalizer.normalize(input, Normalizer.Form.NFKC)
            .replaceAll("\\p{Cf}", "").replaceAll("[\\p{Cc}\\p{Z}]+", " ").strip();
        if (value.isEmpty() || CREDENTIAL.matcher(value).find()) return HIDDEN;
        value = EMAIL.matcher(value).replaceAll(HIDDEN);
        value = NUMBER.matcher(value).replaceAll(HIDDEN);
        if (value.contains("@") || value.length() > 1000) return HIDDEN;
        return value;
    }
}
