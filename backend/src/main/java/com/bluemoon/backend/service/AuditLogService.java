package com.bluemoon.backend.service;

import com.bluemoon.backend.api.ApiException;
import com.bluemoon.backend.repository.AuditLogRepository;
import com.bluemoon.backend.repository.AuditLogRepository.Entry;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;

import static com.bluemoon.backend.api.Values.map;

@Service
public class AuditLogService {
    private final AuditLogRepository repository;
    private final AuditLogSanitizer sanitizer;

    public AuditLogService(AuditLogRepository repository, AuditLogSanitizer sanitizer) {
        this.repository = repository;
        this.sanitizer = sanitizer;
    }

    public Map<String, Object> list(Map<String, String> query) {
        int page = Integer.parseInt(query.getOrDefault("page", "0"));
        int size = Integer.parseInt(query.getOrDefault("size", "20"));
        var rows = repository.search(query, page, size);
        return map("content", rows.entries().stream().map(this::view).toList(),
            "page", page, "size", size, "totalElements", rows.total(),
            "totalPages", Math.ceilDiv(rows.total(), size));
    }

    public Map<String, Object> get(String id) {
        return view(repository.find(UUID.fromString(id)).orElseThrow(ApiException::missing));
    }

    private Map<String, Object> view(Entry row) {
        return map("id", row.id(), "actorId", row.actorId(), "action", row.action(),
            "entityType", row.entityType(), "entityId", row.entityId(),
            "beforeData", sanitizer.snapshot(row.beforeData()), "afterData", sanitizer.snapshot(row.afterData()),
            "occurredAt", row.occurredAt(), "requestId", row.requestId());
    }
}
