package com.bluemoon.backend.api;

import com.bluemoon.backend.security.Actor;
import com.bluemoon.backend.service.NoticeService.InboxChanged;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.context.request.async.DeferredResult;

@RestController
@RequestMapping("/api")
public class NoticeController {
    private final SprintApi api;
    private final Map<DeferredResult<ResponseEntity<?>>, String> listeners = new ConcurrentHashMap<>();

    public NoticeController(SprintApi api) { this.api = api; }

    @GetMapping("/notices")
    public ResponseEntity<?> history(@RequestParam Map<String, String> query, HttpServletRequest request) {
        return api.execute("GET /notices", Map.of(), query, null, request);
    }

    @PostMapping("/notices")
    public ResponseEntity<?> send(@RequestParam Map<String, String> query, @RequestBody Map<String, Object> body,
                                  HttpServletRequest request) {
        return api.execute("POST /notices", Map.of(), query, body, request);
    }

    @PutMapping("/notices/{id}")
    public ResponseEntity<?> update(@PathVariable String id, @RequestParam Map<String, String> query,
                                    @RequestBody Map<String, Object> body, HttpServletRequest request) {
        return api.execute("PUT /notices/{id}", Map.of("id", id), query, body, request);
    }

    @GetMapping("/notices/{id}")
    public ResponseEntity<?> detail(@PathVariable String id, @RequestParam Map<String, String> query, HttpServletRequest request) {
        return api.execute("GET /notices/{id}", Map.of("id", id), query, null, request);
    }

    @GetMapping("/me/notice-recipients")
    public ResponseEntity<?> inbox(@RequestParam Map<String, String> query, HttpServletRequest request) {
        return api.execute("GET /me/notice-recipients", Map.of(), query, null, request);
    }

    @PostMapping("/notice-recipients/{id}/read")
    public ResponseEntity<?> read(@PathVariable String id, @RequestParam Map<String, String> query,
                                  @RequestBody(required=false) Map<String, Object> body, HttpServletRequest request) {
        return api.execute("POST /notice-recipients/{id}/read", Map.of("id", id), query, body, request);
    }

    @PostMapping("/me/notice-recipients/read-all")
    public ResponseEntity<?> readAll(@RequestParam Map<String, String> query,
                                     @RequestBody(required=false) Map<String, Object> body, HttpServletRequest request) {
        return api.execute("POST /me/notice-recipients/read-all", Map.of(), query, body, request);
    }

    // Subscribe before reading to avoid missing a commit between the query and registration.
    // No transaction, database connection or servlet thread is held while waiting.
    @GetMapping("/me/notice-recipients/summary")
    public DeferredResult<ResponseEntity<?>> summary(@RequestParam Map<String, String> query, HttpServletRequest request) {
        var result = new DeferredResult<ResponseEntity<?>>(25000L, ResponseEntity.noContent().build());
        result.onCompletion(() -> listeners.remove(result));
        listeners.put(result, ((Actor) request.getAttribute("actor")).id());
        try {
            var response = api.execute("GET /me/notice-recipients/summary", Map.of(), query, null, request);
            var counts = Values.object(response.getBody());
            if (!Values.text(counts, "total").equals(query.get("total"))
                    || !Values.text(counts, "unread").equals(query.get("unread"))
                    || (query.containsKey("revision") && !Values.text(counts, "revision").equals(query.get("revision"))))
                result.setResult(response);
            return result;
        } catch (RuntimeException e) {
            listeners.remove(result);
            throw e;
        }
    }

    @TransactionalEventListener
    public void inboxChanged(InboxChanged change) {
        listeners.forEach((result, userId) -> {
            if (change.userId() == null || change.userId().equals(userId))
                result.setResult(ResponseEntity.noContent().build());
        });
    }
}
