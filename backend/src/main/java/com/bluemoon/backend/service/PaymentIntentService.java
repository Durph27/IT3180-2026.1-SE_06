package com.bluemoon.backend.service;

import com.bluemoon.backend.api.*;
import com.bluemoon.backend.repository.DomainStore;
import com.bluemoon.backend.security.Actor;
import com.bluemoon.backend.security.IdentityService;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import static com.bluemoon.backend.api.ApiException.*;
import static com.bluemoon.backend.api.Values.*;

@Service
public class PaymentIntentService {
    private static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final DateTimeFormatter ORDER_DATE = DateTimeFormatter.ofPattern("yyMMdd");
    private static final DateTimeFormatter SEPAY_DATE = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private static final Pattern ORDER_CODE_PATTERN = Pattern.compile("(?i)(BM[0-9]{6}[A-F0-9]{8})");

    private final DomainStore db;
    private final ResourceViews views;
    private final VietQrService vietQr;
    private final Contract contract;
    private final TransactionTemplate tx;
    private final AuditContextService auditContext;
    private final String sepayWebhookApiKey;
    private final String gatewayWebhookSecret;
    private final boolean simulationEnabled;
    private final long intentTtlMinutes;

    public PaymentIntentService(
            DomainStore db,
            ResourceViews views,
            VietQrService vietQr,
            Contract contract,
            PlatformTransactionManager txManager,
            AuditContextService auditContext,
            @Value("${app.vietqr.sepay-webhook-api-key:}") String sepayWebhookApiKey,
            @Value("${app.vietqr.gateway-webhook-secret:}") String gatewayWebhookSecret,
            @Value("${app.vietqr.simulation-enabled:false}") boolean simulationEnabled,
            @Value("${app.vietqr.intent-ttl-minutes:15}") long intentTtlMinutes) {
        this.db = db;
        this.views = views;
        this.vietQr = vietQr;
        this.contract = contract;
        this.tx = new TransactionTemplate(txManager);
        this.auditContext = auditContext;
        this.sepayWebhookApiKey = sepayWebhookApiKey == null ? "" : sepayWebhookApiKey.trim();
        this.gatewayWebhookSecret = gatewayWebhookSecret == null ? "" : gatewayWebhookSecret.trim();
        this.simulationEnabled = simulationEnabled;
        this.intentTtlMinutes = intentTtlMinutes > 0 ? intentTtlMinutes : 15;
    }

    public void expireStaleIntents(String requestId) {
        tx.executeWithoutResult(status -> {
            db.lockWrites();
            auditContext.setSystemContext(requestId);
            expireStaleIntentsInTx();
        });
    }

    private void expireStaleIntentsInTx() {
        Instant now = Instant.now();
        for (var intent : db.where("PaymentIntent", "status", "PENDING")) {
            if (!Instant.parse(text(intent, "expiresAt")).isAfter(now)) {
                db.update("PaymentIntent", intent.get("id"), map(
                        "status", "EXPIRED",
                        "version", nextVersion(intent)
                ));
            }
        }
    }

    // Expiration may affect unrelated households. Only the subsequent command
    // belongs to the authenticated actor. Any exception rolls back the transaction.
    private void expireBeforeCommand(Actor actor) {
        auditContext.setActor(null);
        expireStaleIntentsInTx();
        auditContext.setActor(actor.id());
    }

    public Object create(Map<String, Object> b, String idempotencyKey, Actor actor) {
        expireBeforeCommand(actor);
        String householdId = text(b, "householdId");
        var household = views.get("Household", householdId, actor);
        state(household.get("closedAt") == null);

        var rawItems = objects(b.get("items"));
        rule(!rawItems.isEmpty(), "Cần ít nhất một khoản cần thanh toán.");

        BigDecimal total = BigDecimal.ZERO;
        Set<String> seenTargets = new HashSet<>();
        Set<String> apartmentCodes = new TreeSet<>();
        List<String> requestedSignature = new ArrayList<>();
        LocalDate vnToday = today();

        for (var item : rawItems) {
            String field = item.get("invoiceLineId") != null ? "invoiceLineId" : "contributionId";
            String target = text(item, field);
            rule(seenTargets.add(field + ":" + target), "Một đích thanh toán xuất hiện nhiều lần.");
            BigDecimal amount = decimal(item.get("amount"));
            wholeDong(amount);
            rule(amount.signum() > 0, "Số tiền thanh toán phải lớn hơn 0.");
            total = total.add(amount);
            requestedSignature.add(field + ":" + target + ":" + money(amount));

            if (field.equals("invoiceLineId")) {
                var line = db.get("InvoiceLine", target);
                for (var maintenance : db.where("MaintenanceAllocation", "invoiceLineId", target)) {
                    var round = db.get("MaintenanceRound", maintenance.get("roundId"));
                    var fund = db.get("MaintenanceFund", round.get("fundId"));
                    rule(!vnToday.isBefore(date(fund, "openingDate")), "Ngày thanh toán trước ngày mở quỹ bảo trì.");
                }
                var invoice = db.get("Invoice", line.get("invoiceId"));
                var occupancy = db.get("HouseholdApartment", invoice.get("occupancyId"));
                rule(householdId.equals(occupancy.get("householdId")), "Dòng bảng kê không thuộc hộ thanh toán.");
                state(Set.of("ISSUED", "PARTIALLY_PAID").contains(text(invoice, "status")));
                state(Set.of("ISSUED", "CLOSED").contains(text(db.get("BillingPeriod", invoice.get("periodId")), "status")));
                BigDecimal remaining = decimal(line.get("amount")).subtract(views.paid("invoiceLineId", target));
                if (amount.compareTo(remaining) > 0) {
                    throw new ApiException(409, "INSUFFICIENT_OUTSTANDING_BALANCE", "Số tiền thanh toán vượt công nợ còn lại.");
                }
                apartmentCodes.add(text(db.get("Apartment", occupancy.get("apartmentId")), "code"));
            } else {
                var contribution = db.get("Contribution", target);
                rule(householdId.equals(contribution.get("householdId")), "Khoản đóng góp không thuộc hộ thanh toán.");
                var campaign = db.get("ContributionCampaign", contribution.get("campaignId"));
                rule(!vnToday.isBefore(date(campaign, "startDate")) && !vnToday.isAfter(date(campaign, "endDate")),
                        "Ngoài thời gian tiếp nhận của chiến dịch đóng góp.");
                for (var occupancy : db.where("HouseholdApartment", "householdId", householdId)) {
                    if (active(occupancy, vnToday)) {
                        apartmentCodes.add(text(db.get("Apartment", occupancy.get("apartmentId")), "code"));
                    }
                }
            }
        }
        Collections.sort(requestedSignature);

        // Reuse active unexpired PENDING intent if it targets the exact same items and amounts.
        Instant now = Instant.now();
        for (var existing : db.where("PaymentIntent", "householdId", householdId)) {
            if (!"PENDING".equals(existing.get("status"))) continue;
            if (!Instant.parse(text(existing, "expiresAt")).isAfter(now)) continue;
            List<String> existingSignature = new ArrayList<>();
            for (var existingItem : db.where("PaymentIntentItem", "intentId", existing.get("id"))) {
                String f = existingItem.get("invoiceLineId") != null ? "invoiceLineId" : "contributionId";
                existingSignature.add(f + ":" + text(existingItem, f) + ":" + money(decimal(existingItem.get("amount"))));
            }
            Collections.sort(existingSignature);
            if (existingSignature.equals(requestedSignature)) {
                return views.decorate("PaymentIntent", existing, actor);
            }
        }

        // Reject if any target is reserved by another active PENDING intent.
        for (var item : rawItems) {
            String field = item.get("invoiceLineId") != null ? "invoiceLineId" : "contributionId";
            String target = text(item, field);
            for (var existingItem : db.where("PaymentIntentItem", field, target)) {
                var other = db.get("PaymentIntent", existingItem.get("intentId"));
                if ("PENDING".equals(other.get("status")) && Instant.parse(text(other, "expiresAt")).isAfter(now)) {
                    throw new ApiException(409, "TARGET_RESERVED", "Khoản thu đang được giữ chỗ trong một mã QR khác.");
                }
            }
        }

        if (apartmentCodes.isEmpty()) {
            for (var occupancy : db.where("HouseholdApartment", "householdId", householdId)) {
                if (active(occupancy, vnToday)) {
                    apartmentCodes.add(text(db.get("Apartment", occupancy.get("apartmentId")), "code"));
                }
            }
        }

        String merchantOrderId = generateMerchantOrderId();
        String transferContent = vietQr.buildTransferContent(apartmentCodes, merchantOrderId);
        String qrContent = vietQr.generateEmvQr(total, transferContent);
        Instant expiresAt = now.plus(Duration.ofMinutes(intentTtlMinutes));

        var intent = db.insert("PaymentIntent", map(
                "householdId", householdId,
                "createdBy", actor.id(),
                "providerCode", text(b, "providerCode").trim().toUpperCase(Locale.ROOT),
                "merchantOrderId", merchantOrderId,
                "idempotencyKey", idempotencyKey,
                "expectedAmount", money(total),
                "currency", "VND",
                "status", "PENDING",
                "expiresAt", expiresAt.toString(),
                "version", 0L,
                "paymentId", null,
                "qrContent", qrContent,
                "checkoutUrl", null
        ));

        for (var item : rawItems) {
            db.insert("PaymentIntentItem", map(
                    "intentId", intent.get("id"),
                    "invoiceLineId", item.get("invoiceLineId"),
                    "contributionId", item.get("contributionId"),
                    "amount", money(decimal(item.get("amount")))
            ));
        }
        return views.decorate("PaymentIntent", intent, actor);
    }

    public Object cancel(String id, Map<String, Object> body, Actor actor) {
        expireBeforeCommand(actor);
        var intent = views.get("PaymentIntent", id, actor);
        state("PENDING".equals(intent.get("status")));
        long expectedVersion = ((Number) body.get("version")).longValue();
        long currentVersion = ((Number) intent.get("version")).longValue();
        if (expectedVersion != currentVersion) {
            throw new ApiException(409, "VERSION_CONFLICT", "Trạng thái mã thanh toán đã thay đổi, vui lòng tải lại.");
        }
        var updated = db.update("PaymentIntent", id, map(
                "status", "CANCELLED",
                "version", currentVersion + 1
        ));
        return views.decorate("PaymentIntent", updated, actor);
    }

    public Map<String, Object> simulateSePay(String intentId, Actor actor, String requestId) {
        if (!simulationEnabled) {
            throw ApiException.missing();
        }
        var intent = views.get("PaymentIntent", intentId, actor);
        String orderId = text(intent, "merchantOrderId");
        String eventId = "sim-" + UUID.randomUUID();
        String txId = "SIM" + UUID.randomUUID().toString().replace("-", "").substring(0, 12).toUpperCase(Locale.ROOT);
        BigDecimal amount = decimal(intent.get("expectedAmount"));
        String payloadHash = IdentityService.sha256(eventId + "|" + orderId + "|" + money(amount));
        settleEvent("SEPAY", eventId, orderId, txId, "SUCCEEDED", amount, "VND", Instant.now(), payloadHash, true, true, requestId, actor.id());
        return views.get("PaymentIntent", intentId, actor);
    }

    public Map<String, Object> handleSePayWebhook(String authHeader, byte[] rawBody, String requestId) {
        if (sepayWebhookApiKey.isEmpty() || !matchesApiKey(authHeader, sepayWebhookApiKey)) {
            throw new ApiException(401, "AUTHENTICATION_FAILED", "Xác thực webhook SePay thất bại.");
        }
        String rawText = new String(rawBody == null ? new byte[0] : rawBody, StandardCharsets.UTF_8);
        Map<String, Object> payload;
        try {
            payload = object(contract.json.readValue(rawText, Map.class));
        } catch (Exception e) {
            throw ApiException.bad("Payload webhook SePay không hợp lệ.");
        }
        String transferType = text(payload, "transferType");
        if (transferType != null && !"in".equalsIgnoreCase(transferType.trim())) {
            return map("success", true, "result", "IGNORED");
        }
        String merchantOrderId = extractOrderId(payload);
        if (merchantOrderId == null) {
            return map("success", true, "result", "IGNORED_UNMATCHED");
        }
        Object rawTransferAmount = payload.get("transferAmount");
        if (rawTransferAmount == null) {
            throw ApiException.bad("Thiếu transferAmount trong webhook SePay.");
        }
        BigDecimal amount;
        try {
            amount = decimal(rawTransferAmount).setScale(2, RoundingMode.UNNECESSARY);
        } catch (RuntimeException e) {
            throw ApiException.bad("transferAmount phải là số nguyên đồng.");
        }
        String payloadHash = IdentityService.sha256(rawText);
        String rawId = text(payload, "id");
        String eventId = rawId != null && !rawId.isBlank() ? "sepay-" + rawId.trim() : "sepay-h-" + payloadHash.substring(0, 24);
        String ref = text(payload, "referenceCode");
        String providerTxId = ref != null && !ref.isBlank() ? ref.trim() : eventId;
        Instant paidAt = parseSePayDate(text(payload, "transactionDate"));

        String result = settleEvent("SEPAY", eventId, merchantOrderId, providerTxId, "SUCCEEDED", amount, "VND", paidAt, payloadHash, true, false, requestId, null);
        return map("success", true, "eventId", eventId, "result", result);
    }

    public Map<String, Object> handleGatewayEvent(String providerCode, String timestampHeader, String signatureHeader, byte[] rawBody, String requestId) {
        if (gatewayWebhookSecret.isEmpty()) {
            throw ApiException.missing();
        }
        long ts;
        try {
            ts = Long.parseLong(Objects.requireNonNull(timestampHeader).trim());
        } catch (RuntimeException e) {
            throw new ApiException(401, "AUTHENTICATION_FAILED", "Thiếu hoặc sai X-Gateway-Timestamp.");
        }
        long nowSec = Instant.now().getEpochSecond();
        if (Math.abs(nowSec - ts) > 300) {
            throw new ApiException(401, "AUTHENTICATION_FAILED", "Timestamp webhook đã hết hạn.");
        }
        String rawText = new String(rawBody == null ? new byte[0] : rawBody, StandardCharsets.UTF_8);
        String expectedSig = hmacSha256Hex(gatewayWebhookSecret, ts + "." + rawText);
        if (signatureHeader == null || !constantTimeEquals(expectedSig, signatureHeader.trim().toLowerCase(Locale.ROOT))) {
            throw new ApiException(401, "AUTHENTICATION_FAILED", "Chữ ký webhook không hợp lệ.");
        }
        Map<String, Object> body;
        try {
            body = object(contract.normalize(contract.json.readValue(rawText, Map.class)));
        } catch (Exception e) {
            throw ApiException.bad("JSON sự kiện gateway không hợp lệ.");
        }
        var schema = object(contract.section("schemas").get("GatewayEvent"));
        contract.validate(body, schema, "body");

        String result = settleEvent(
                providerCode.trim().toUpperCase(Locale.ROOT),
                text(body, "eventId"),
                text(body, "merchantOrderId"),
                text(body, "providerTransactionId"),
                text(body, "status"),
                decimal(body.get("amount")),
                text(body, "currency"),
                OffsetDateTime.parse(text(body, "paidAt")).toInstant(),
                IdentityService.sha256(rawText),
                true,
                true,
                requestId, null
        );
        return map("eventId", text(body, "eventId"), "result", result);
    }

    private String settleEvent(
            String providerCode,
            String eventId,
            String merchantOrderId,
            String providerTxId,
            String incomingStatus,
            BigDecimal amount,
            String currency,
            Instant paidAt,
            String payloadHash,
            boolean signatureValid,
            boolean strictUnknownOrder,
            String requestId, String simulationActorId) {
        return tx.execute(txStatus -> {
            db.lockWrites();
            auditContext.setSystemContext(requestId);
            expireStaleIntentsInTx();
            if (simulationActorId != null) auditContext.setActor(simulationActorId);

            // Deduplication on (providerCode, eventId)
            for (var existing : db.where("PaymentEvent", "eventId", eventId)) {
                if (!providerCode.equals(existing.get("providerCode"))) continue;
                if (payloadHash.equals(existing.get("payloadHash"))) {
                    return "DUPLICATE";
                }
                throw new ApiException(409, "EVENT_PAYLOAD_CONFLICT", "Sự kiện trùng mã nhưng khác nội dung.");
            }

            var matchingIntents = db.where("PaymentIntent", "merchantOrderId", merchantOrderId);
            if (matchingIntents.isEmpty()) {
                if (strictUnknownOrder) {
                    throw new ApiException(422, "UNKNOWN_MERCHANT_ORDER", "Không tìm thấy đơn thanh toán.");
                }
                return "UNKNOWN_MERCHANT_ORDER";
            }
            var intent = matchingIntents.getFirst();
            String intentId = text(intent, "id");

            // Check duplicate providerTransactionId across different intents
            if (providerTxId != null) {
                for (var existingPay : db.where("Payment", "externalRef", providerTxId)) {
                    if (!intentId.equals(existingPay.get("intentId"))) {
                        recordEvent(intentId, providerCode, eventId, providerTxId, signatureValid, "REVIEW_REQUIRED", payloadHash);
                        return "REVIEW_REQUIRED";
                    }
                }
            }

            String currentStatus = text(intent, "status");
            if ("SUCCEEDED".equals(currentStatus)) {
                var existingPay = db.get("Payment", intent.get("paymentId"));
                boolean sameTx = Objects.equals(providerTxId, existingPay.get("externalRef"));
                boolean sameAmount = amount.compareTo(decimal(existingPay.get("amount"))) == 0;
                String outcome = (sameTx && sameAmount && "VND".equals(currency) && "SUCCEEDED".equals(incomingStatus))
                        ? "DUPLICATE"
                        : "REVIEW_REQUIRED";
                recordEvent(intentId, providerCode, eventId, providerTxId, signatureValid, outcome, payloadHash);
                return outcome;
            }

            if (paidAt.isAfter(Instant.now().plusSeconds(60))) {
                recordEvent(intentId, providerCode, eventId, providerTxId, signatureValid, "REJECTED", payloadHash);
                return "REJECTED";
            }

            if (!"PENDING".equals(currentStatus)) {
                recordEvent(intentId, providerCode, eventId, providerTxId, signatureValid, "REVIEW_REQUIRED", payloadHash);
                return "REVIEW_REQUIRED";
            }

            if ("FAILED".equals(incomingStatus)) {
                db.update("PaymentIntent", intentId, map(
                        "status", "FAILED",
                        "version", nextVersion(intent)
                ));
                recordEvent(intentId, providerCode, eventId, providerTxId, signatureValid, "PROCESSED", payloadHash);
                return "PROCESSED";
            }

            if (amount.compareTo(decimal(intent.get("expectedAmount"))) != 0 || !"VND".equals(currency)) {
                recordEvent(intentId, providerCode, eventId, providerTxId, signatureValid, "REVIEW_REQUIRED", payloadHash);
                return "REVIEW_REQUIRED";
            }

            var items = db.where("PaymentIntentItem", "intentId", intentId);
            if (items.isEmpty()) {
                recordEvent(intentId, providerCode, eventId, providerTxId, signatureValid, "REVIEW_REQUIRED", payloadHash);
                return "REVIEW_REQUIRED";
            }

            String householdId = text(intent, "householdId");
            var household = db.get("Household", householdId);
            Set<String> invoices = new TreeSet<>();
            Set<String> apartmentCodes = new TreeSet<>();
            List<Map<String, Object>> snapshotAllocations = new ArrayList<>();
            LocalDate paidDay = paidAt.atZone(VN_ZONE).toLocalDate();

            for (var item : items) {
                BigDecimal itemAmount = decimal(item.get("amount"));
                String description;
                if (item.get("invoiceLineId") != null) {
                    String lineId = text(item, "invoiceLineId");
                    var line = db.get("InvoiceLine", lineId);
                    BigDecimal remaining = decimal(line.get("amount")).subtract(views.paid("invoiceLineId", lineId));
                    if (itemAmount.compareTo(remaining) > 0) {
                        recordEvent(intentId, providerCode, eventId, providerTxId, signatureValid, "REVIEW_REQUIRED", payloadHash);
                        return "REVIEW_REQUIRED";
                    }
                    var invoice = db.get("Invoice", line.get("invoiceId"));
                    var occupancy = db.get("HouseholdApartment", invoice.get("occupancyId"));
                    invoices.add(text(invoice, "id"));
                    description = text(line, "description");
                    apartmentCodes.add(text(db.get("Apartment", occupancy.get("apartmentId")), "code"));
                } else {
                    String contribId = text(item, "contributionId");
                    var contrib = db.get("Contribution", contribId);
                    var campaign = db.get("ContributionCampaign", contrib.get("campaignId"));
                    description = text(campaign, "name");
                    for (var occ : db.where("HouseholdApartment", "householdId", householdId)) {
                        if (active(occ, paidDay)) {
                            apartmentCodes.add(text(db.get("Apartment", occ.get("apartmentId")), "code"));
                        }
                    }
                }
                snapshotAllocations.add(map(
                        "invoiceLineId", item.get("invoiceLineId"),
                        "contributionId", item.get("contributionId"),
                        "description", description,
                        "amount", money(itemAmount)
                ));
            }

            var payment = db.insert("Payment", map(
                    "householdId", householdId,
                    "intentId", intentId,
                    "recordedBy", null,
                    "paymentNo", PaymentService.generateDocumentNo("PAY"),
                    "channel", "QR",
                    "amount", money(amount),
                    "paidAt", paidAt.toString(),
                    "status", "POSTED",
                    "externalRef", providerTxId,
                    "idempotencyKey", "intent:" + intentId
            ));

            for (var item : items) {
                db.insert("PaymentAllocation", map(
                        "paymentId", payment.get("id"),
                        "invoiceLineId", item.get("invoiceLineId"),
                        "contributionId", item.get("contributionId"),
                        "amount", money(decimal(item.get("amount")))
                ));
            }

            for (String invoiceId : invoices) {
                refreshInvoice(invoiceId);
            }

            String receiptNo = PaymentService.generateDocumentNo("REC");
            String issuedAt = Instant.now().toString();
            String payer = text(household, "code");
            for (var member : db.where("HouseholdMember", "householdId", householdId)) {
                if (active(member, paidDay) && Boolean.TRUE.equals(member.get("isHead"))) {
                    payer = text(db.get("Resident", member.get("residentId")), "fullName");
                }
            }
            if (apartmentCodes.isEmpty()) {
                for (var occ : db.where("HouseholdApartment", "householdId", householdId)) {
                    if (active(occ, paidDay)) {
                        apartmentCodes.add(text(db.get("Apartment", occ.get("apartmentId")), "code"));
                    }
                }
            }

            var snapshot = map(
                    "schemaVersion", 1,
                    "paymentNo", payment.get("paymentNo"),
                    "receiptNo", receiptNo,
                    "householdCode", household.get("code"),
                    "apartmentCodes", apartmentCodes.stream().toList(),
                    "payerDisplayName", payer,
                    "channel", "QR",
                    "amount", money(amount),
                    "currency", "VND",
                    "paidAt", payment.get("paidAt"),
                    "issuedAt", issuedAt,
                    "recordedByDisplayName", "Hệ thống (VietQR - " + providerCode + ")",
                    "allocations", snapshotAllocations
            );
            db.insert("Receipt", map(
                    "paymentId", payment.get("id"),
                    "receiptNo", receiptNo,
                    "issuedAt", issuedAt,
                    "snapshot", snapshot
            ));

            var updatedIntent = db.update("PaymentIntent", intentId, map(
                    "status", "SUCCEEDED",
                    "paymentId", payment.get("id"),
                    "version", nextVersion(intent)
            ));
            recordEvent(intentId, providerCode, eventId, providerTxId, signatureValid, "PROCESSED", payloadHash);

            if (!auditContext.usesDatabaseAudit()) {
                db.insert("AuditLog", map(
                    "actorId", simulationActorId,
                    "action", "GATEWAY_SETTLE",
                    "entityType", "PaymentIntent",
                    "entityId", intentId,
                    "beforeData", map("status", intent.get("status")),
                    "afterData", map("status", updatedIntent.get("status")),
                    "occurredAt", Instant.now().toString(),
                    "requestId", requestId == null ? UUID.randomUUID().toString() : requestId
                ));
            }
            return "PROCESSED";
        });
    }

    private void recordEvent(String intentId, String providerCode, String eventId, String providerTxId,
                             boolean signatureValid, String processingStatus, String payloadHash) {
        db.insert("PaymentEvent", map(
                "intentId", intentId,
                "providerCode", providerCode,
                "eventId", eventId,
                "providerTransactionId", providerTxId,
                "receivedAt", Instant.now().toString(),
                "signatureValid", signatureValid,
                "processingStatus", processingStatus,
                "payloadHash", payloadHash
        ));
    }

    private void refreshInvoice(String invoiceId) {
        var lines = db.where("InvoiceLine", "invoiceId", invoiceId);
        BigDecimal total = BigDecimal.ZERO;
        BigDecimal paid = BigDecimal.ZERO;
        for (var line : lines) {
            total = total.add(decimal(line.get("amount")));
            paid = paid.add(views.paid("invoiceLineId", line.get("id")));
        }
        var invoice = db.get("Invoice", invoiceId);
        String status = paid.signum() == 0 ? "ISSUED" : paid.compareTo(total) == 0 ? "PAID" : "PARTIALLY_PAID";
        db.update("Invoice", invoiceId, map("status", status, "version", BillingService.next(invoice)));
    }

    private String generateMerchantOrderId() {
        String datePart = ORDER_DATE.format(today());
        String hex = UUID.randomUUID().toString().replace("-", "").substring(0, 8).toUpperCase(Locale.ROOT);
        return "BM" + datePart + hex;
    }

    private String extractOrderId(Map<String, Object> payload) {
        for (String key : List.of("code", "content", "description")) {
            String val = text(payload, key);
            if (val == null || val.isBlank()) continue;
            Matcher m = ORDER_CODE_PATTERN.matcher(val);
            if (m.find()) {
                return m.group(1).toUpperCase(Locale.ROOT);
            }
        }
        return null;
    }

    private Instant parseSePayDate(String raw) {
        if (raw == null || raw.isBlank()) return Instant.now();
        String trimmed = raw.trim();
        try {
            return LocalDateTime.parse(trimmed, SEPAY_DATE).atZone(VN_ZONE).toInstant();
        } catch (DateTimeParseException ignored) {
        }
        try {
            return OffsetDateTime.parse(trimmed).toInstant();
        } catch (DateTimeParseException ignored) {
        }
        return Instant.now();
    }

    private static boolean matchesApiKey(String authHeader, String expected) {
        if (authHeader == null) return false;
        String trimmed = authHeader.trim();
        if (trimmed.length() < 7 || !trimmed.substring(0, 7).equalsIgnoreCase("Apikey ")) {
            return false;
        }
        String provided = trimmed.substring(7).trim();
        return constantTimeEquals(expected, provided);
    }

    private static boolean constantTimeEquals(String a, String b) {
        return MessageDigest.isEqual(a.getBytes(StandardCharsets.UTF_8), b.getBytes(StandardCharsets.UTF_8));
    }

    private static String hmacSha256Hex(String secret, String message) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(message.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private static void wholeDong(BigDecimal value) {
        rule(value.stripTrailingZeros().scale() <= 0, "Số tiền thanh toán phải là đồng nguyên.");
    }

    private static long nextVersion(Map<String, Object> row) {
        return ((Number) row.get("version")).longValue() + 1;
    }
}
