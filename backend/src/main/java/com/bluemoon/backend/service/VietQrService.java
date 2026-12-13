package com.bluemoon.backend.service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import static com.bluemoon.backend.api.Values.map;

/**
 * Generates NAPAS 247 / EMVCo QR payloads (VietQR) with CRC-16/CCITT-FALSE checksums.
 */
@Service
public class VietQrService {
    private static final String NAPAS_GUID = "A000000727";
    private static final String SERVICE_ACCOUNT_TRANSFER = "QRIBFTTA";

    private final String bankBin;
    private final String bankName;
    private final String accountNo;
    private final String accountName;
    private final boolean simulationEnabled;
    private final long intentTtlMinutes;

    public VietQrService(
            @Value("${app.vietqr.bank-bin:970422}") String bankBin,
            @Value("${app.vietqr.bank-name:MB Bank}") String bankName,
            @Value("${app.vietqr.account-no:0123456789}") String accountNo,
            @Value("${app.vietqr.account-name:BAN QUAN TRI CHUNG CU BLUEMOON}") String accountName,
            @Value("${app.vietqr.simulation-enabled:false}") boolean simulationEnabled,
            @Value("${app.vietqr.intent-ttl-minutes:15}") long intentTtlMinutes) {
        this.bankBin = bankBin == null ? "" : bankBin.trim();
        this.bankName = bankName == null ? "" : bankName.trim();
        this.accountNo = accountNo == null ? "" : accountNo.trim();
        this.accountName = accountName == null ? "" : accountName.trim();
        this.simulationEnabled = simulationEnabled;
        this.intentTtlMinutes = intentTtlMinutes > 0 ? intentTtlMinutes : 15;
    }

    public Map<String, Object> publicConfig() {
        return map(
                "bankBin", bankBin,
                "bankName", bankName,
                "accountNo", accountNo,
                "accountName", accountName,
                "simulationEnabled", simulationEnabled,
                "intentTtlMinutes", intentTtlMinutes
        );
    }

    public String buildTransferContent(Collection<String> apartmentCodes, String merchantOrderId) {
        String order = Objects.toString(merchantOrderId, "").trim().toUpperCase(Locale.ROOT);
        String apt = apartmentCodes == null || apartmentCodes.isEmpty()
                ? ""
                : sanitizeAscii(apartmentCodes.iterator().next(), 16);
        String raw = apt.isEmpty() ? "BM " + order : "BM " + apt + " " + order;
        if (raw.length() <= 50) return raw;
        return ("BM " + order).substring(0, Math.min(50, ("BM " + order).length()));
    }

    public String generateEmvQr(BigDecimal amountWholeDong, String transferContent) {
        String beneficiary = tlv("00", bankBin) + tlv("01", accountNo);
        String consumerAccount = tlv("00", NAPAS_GUID) + tlv("01", beneficiary) + tlv("02", SERVICE_ACCOUNT_TRANSFER);

        StringBuilder sb = new StringBuilder();
        sb.append(tlv("00", "01"));
        sb.append(tlv("01", "12"));
        sb.append(tlv("38", consumerAccount));
        sb.append(tlv("53", "704"));
        if (amountWholeDong != null && amountWholeDong.signum() > 0) {
            sb.append(tlv("54", amountWholeDong.setScale(0, RoundingMode.UNNECESSARY).toPlainString()));
        }
        sb.append(tlv("58", "VN"));
        String cleanPurpose = sanitizeAscii(transferContent, 50);
        if (!cleanPurpose.isEmpty()) {
            sb.append(tlv("62", tlv("08", cleanPurpose)));
        }
        String withoutCrc = sb.toString() + "6304";
        return withoutCrc + crc16CcittFalse(withoutCrc);
    }

    public static String tlv(String tag, String value) {
        String v = Objects.toString(value, "");
        int len = v.getBytes(StandardCharsets.UTF_8).length;
        if (len > 99) throw new IllegalArgumentException("EMVCo TLV field exceeds 99 bytes for tag " + tag);
        return tag + String.format("%02d", len) + v;
    }

    public static String sanitizeAscii(String input, int maxLen) {
        if (input == null || input.isBlank()) return "";
        String normalized = Normalizer.normalize(input, Normalizer.Form.NFD)
                .replaceAll("\\p{M}", "")
                .replace('Đ', 'D')
                .replace('đ', 'd')
                .toUpperCase(Locale.ROOT)
                .replaceAll("[^A-Z0-9 ]", " ")
                .replaceAll("\\s+", " ")
                .trim();
        return normalized.length() <= maxLen ? normalized : normalized.substring(0, maxLen).trim();
    }

    public static String crc16CcittFalse(String payload) {
        int crc = 0xFFFF;
        byte[] bytes = payload.getBytes(StandardCharsets.UTF_8);
        for (byte b : bytes) {
            crc ^= (b & 0xFF) << 8;
            for (int i = 0; i < 8; i++) {
                if ((crc & 0x8000) != 0) {
                    crc = ((crc << 1) ^ 0x1021) & 0xFFFF;
                } else {
                    crc = (crc << 1) & 0xFFFF;
                }
            }
        }
        return String.format("%04X", crc);
    }

    public static boolean verifyEmvCrc(String qr) {
        if (qr == null || qr.length() < 8) return false;
        int idx = qr.length() - 4;
        String prefix = qr.substring(0, idx);
        String actual = qr.substring(idx);
        return prefix.endsWith("6304") && crc16CcittFalse(prefix).equalsIgnoreCase(actual);
    }
}
