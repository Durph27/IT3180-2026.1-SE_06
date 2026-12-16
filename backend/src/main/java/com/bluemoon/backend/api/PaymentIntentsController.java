package com.bluemoon.backend.api;

import com.bluemoon.backend.security.Actor;
import com.bluemoon.backend.security.IdentityService;
import com.bluemoon.backend.service.PaymentIntentService;
import com.bluemoon.backend.service.VietQrService;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.Map;
import java.util.Objects;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
public class PaymentIntentsController {
    private final SprintApi api;
    private final PaymentIntentService service;
    private final VietQrService vietQr;
    private final IdentityService identities;

    public PaymentIntentsController(SprintApi api, PaymentIntentService service, VietQrService vietQr, IdentityService identities) {
        this.api = api;
        this.service = service;
        this.vietQr = vietQr;
        this.identities = identities;
    }

    @GetMapping("/vietqr/config")
    public ResponseEntity<?> getVietQrConfig() {
        return ResponseEntity.ok(vietQr.publicConfig());
    }

    @GetMapping("/payment-intents")
    public ResponseEntity<?> getPaymentIntents(
            @PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query,
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        service.expireStaleIntents((String) request.getAttribute("requestId"));
        return api.execute("GET /payment-intents", path, query, body, request);
    }

    @PostMapping("/payment-intents")
    public ResponseEntity<?> postPaymentIntents(
            @PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query,
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("POST /payment-intents", path, query, body, request);
    }

    @GetMapping("/payment-intents/{id}")
    public ResponseEntity<?> getPaymentIntentById(
            @PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query,
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        service.expireStaleIntents((String) request.getAttribute("requestId"));
        return api.execute("GET /payment-intents/{id}", path, query, body, request);
    }

    @PostMapping("/payment-intents/{id}/cancel")
    public ResponseEntity<?> cancelPaymentIntent(
            @PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query,
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("POST /payment-intents/{id}/cancel", path, query, body, request);
    }

    @GetMapping("/payment-intents/{id}/events")
    public ResponseEntity<?> getPaymentIntentEvents(
            @PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query,
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("GET /payment-intents/{id}/events", path, query, body, request);
    }

    @PostMapping("/payment-intents/{id}/simulate-sepay")
    public ResponseEntity<?> simulateSePay(
            @PathVariable String id,
            HttpServletRequest request) {
        try {
            java.util.UUID.fromString(id);
        } catch (IllegalArgumentException e) {
            throw ApiException.bad("id sai định dạng.");
        }
        Actor actor = identities.actor(((Actor) request.getAttribute("actor")).id());
        if (!actor.can("payment-intent.create")) {
            throw new ApiException(403, "PERMISSION_DENIED", "Bạn không có quyền thao tác.");
        }
        String reqId = Objects.toString(request.getAttribute("requestId"), null);
        return ResponseEntity.ok(service.simulateSePay(id, actor, reqId));
    }

    @PostMapping("/webhooks/sepay")
    public ResponseEntity<?> receiveSePayWebhook(
            @RequestHeader(value = "Authorization", required = false) String authorization,
            HttpServletRequest request) throws IOException {
        byte[] rawBody = request.getInputStream().readAllBytes();
        String reqId = Objects.toString(request.getAttribute("requestId"), null);
        return ResponseEntity.ok(service.handleSePayWebhook(authorization, rawBody, reqId));
    }

    @PostMapping("/payment-gateways/{providerCode}/events")
    public ResponseEntity<?> receiveGatewayEvent(
            @PathVariable String providerCode,
            @RequestHeader(value = "X-Gateway-Timestamp", required = false) String timestamp,
            @RequestHeader(value = "X-Gateway-Signature", required = false) String signature,
            HttpServletRequest request) throws IOException {
        byte[] rawBody = request.getInputStream().readAllBytes();
        String reqId = Objects.toString(request.getAttribute("requestId"), null);
        return ResponseEntity.ok(service.handleGatewayEvent(providerCode, timestamp, signature, rawBody, reqId));
    }
}
