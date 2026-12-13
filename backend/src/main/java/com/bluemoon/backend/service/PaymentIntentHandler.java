package com.bluemoon.backend.service;

import com.bluemoon.backend.api.FeatureHandler;
import com.bluemoon.backend.security.Actor;
import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.stereotype.Component;

@Component
public class PaymentIntentHandler implements FeatureHandler {
    private final PaymentIntentService service;

    public PaymentIntentHandler(PaymentIntentService service) {
        this.service = service;
    }

    @Override
    public boolean supports(String path) {
        return "payment-intents".equals(path.split("/")[1]);
    }

    @Override
    public Object execute(String method, String path, Map<String, String> ids, Map<String, Object> body, HttpServletRequest request, Actor actor) {
        if (path.endsWith("/cancel")) {
            return service.cancel(ids.get("id"), body, actor);
        }
        return service.create(body, request.getHeader("Idempotency-Key"), actor);
    }
}
