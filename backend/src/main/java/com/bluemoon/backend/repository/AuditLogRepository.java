package com.bluemoon.backend.repository;

import com.bluemoon.backend.api.ApiException;
import java.time.OffsetDateTime;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class AuditLogRepository {
    private static final String SELECT = """
        SELECT id, actor_id, action, entity_type, entity_id, before_data, after_data, occurred_at, request_id
        FROM audit_log
        """;
    private static final Map<String, String> COLUMNS = Map.of(
        "id", "id", "actorId", "actor_id", "action", "action", "entityType", "entity_type",
        "entityId", "entity_id", "occurredAt", "occurred_at", "requestId", "request_id");

    // Keep snapshots as text until the disclosure policy has handled malformed legacy data.
    public record Entry(String id, String actorId, String action, String entityType, String entityId,
                        String beforeData, String afterData, String occurredAt, String requestId) {}
    public record Page(List<Entry> entries, long total) {}

    private static final RowMapper<Entry> ROW = (rs, index) -> new Entry(
        rs.getString("id"), rs.getString("actor_id"), rs.getString("action"), rs.getString("entity_type"),
        rs.getString("entity_id"), rs.getString("before_data"), rs.getString("after_data"),
        rs.getObject("occurred_at", OffsetDateTime.class).toInstant().toString(), rs.getString("request_id"));

    private final JdbcTemplate jdbc;

    public AuditLogRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<Entry> find(UUID id) {
        return jdbc.query(SELECT + " WHERE id = ?", ROW, id).stream().findFirst();
    }

    public Page search(Map<String, String> query, int page, int size) {
        String order = orderBy(query.getOrDefault("sort", "id,asc"));
        var conditions = new StringJoiner(" AND ");
        var args = new ArrayList<Object>();
        for (String field : List.of("actorId", "entityType", "entityId", "action", "requestId")) {
            String value = query.get(field);
            if (value == null) continue;
            if (value.isBlank()) throw ApiException.bad(field + " không được để trống.");
            conditions.add(COLUMNS.get(field) + " = ?");
            args.add(field.equals("actorId") || field.equals("entityId") ? UUID.fromString(value) : value);
        }
        if (query.containsKey("from")) {
            conditions.add("occurred_at >= ?");
            args.add(OffsetDateTime.parse(query.get("from")));
        }
        if (query.containsKey("to")) {
            conditions.add("occurred_at < ?");
            args.add(OffsetDateTime.parse(query.get("to")));
        }
        String where = conditions.length() == 0 ? "" : " WHERE " + conditions;
        long total = jdbc.queryForObject("SELECT COUNT(*) FROM audit_log" + where, Long.class, args.toArray());
        long offset = (long) page * size;
        if (offset >= total) return new Page(List.of(), total);
        args.add(size);
        args.add(offset);
        return new Page(jdbc.query(SELECT + where + order + " LIMIT ? OFFSET ?", ROW, args.toArray()), total);
    }

    private String orderBy(String sort) {
        String[] parts = sort.split(",", -1);
        String column = COLUMNS.get(parts[0]);
        if (column == null || parts.length != 2 || !Set.of("asc", "desc").contains(parts[1])) {
            throw ApiException.bad("Sắp xếp nhật ký không được hỗ trợ.");
        }
        boolean asc = parts[1].equals("asc");
        String direction = asc ? " ASC" : " DESC";
        String order = " ORDER BY " + column + direction;
        if (column.equals("actor_id")) order += asc ? " NULLS FIRST" : " NULLS LAST";
        return column.equals("id") ? order : order + ", id" + direction;
    }
}
