package com.bluemoon.backend.api;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/audit-logs")
public class AuditLogController {
    private final SprintApi api;

    public AuditLogController(SprintApi api) {
        this.api = api;
    }

    @GetMapping
    public ResponseEntity<?> list(@RequestParam Map<String, String> query,
            @RequestBody(required = false) Map<String, Object> body, HttpServletRequest request) {
        return api.execute("GET /audit-logs", Map.of(), query, body, request);
    }

    @GetMapping("/{id}")
    public ResponseEntity<?> get(@PathVariable Map<String, String> path, @RequestParam Map<String, String> query,
            @RequestBody(required = false) Map<String, Object> body, HttpServletRequest request) {
        return api.execute("GET /audit-logs/{id}", path, query, body, request);
    }
}
