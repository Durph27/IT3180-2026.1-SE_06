package com.bluemoon.backend.service;

import com.bluemoon.backend.api.ApiException;
import com.bluemoon.backend.api.FeatureHandler;
import com.bluemoon.backend.security.Actor;
import jakarta.servlet.http.HttpServletRequest;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.*;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;
import static com.bluemoon.backend.api.Values.*;
import static com.bluemoon.backend.api.ApiException.*;

@Service
public class NoticeService implements FeatureHandler {
    /** A null userId wakes all resident inboxes after a broadcast commits. */
    public record InboxChanged(String userId) {}

    private final JdbcTemplate jdbc;
    private final ApplicationEventPublisher events;

    public NoticeService(JdbcTemplate jdbc, ApplicationEventPublisher events) {
        this.jdbc = jdbc;
        this.events = events;
    }

    public boolean supports(String path) {
        return path.startsWith("/notices") || path.startsWith("/notice-recipients/")
                || path.startsWith("/me/notice-recipients");
    }

    public Object execute(String method, String path, Map<String, String> ids, Map<String, Object> body,
                          HttpServletRequest request, Actor actor) {
        boolean history = path.startsWith("/notices");
        if (!actor.roles().contains(history ? "MANAGER" : "RESIDENT"))
            throw new ApiException(403, "PERMISSION_DENIED", "Bạn không có quyền thao tác.");
        UUID user = UUID.fromString(actor.id());
        return switch (method + " " + path) {
            case "POST /notices" -> send(user, body);
            case "PUT /notices/{id}" -> update(UUID.fromString(ids.get("id")), body);
            case "GET /notices/{id}" -> detail(UUID.fromString(ids.get("id")));
            case "GET /notices", "GET /me/notice-recipients" -> list(request, history, user);
            case "GET /me/notice-recipients/summary" -> summary(user);
            case "POST /notice-recipients/{id}/read" -> read(user, UUID.fromString(ids.get("id")), request.getParameter("version"));
            case "POST /me/notice-recipients/read-all" -> readAll(user, request.getParameter("revision"));
            default -> throw missing();
        };
    }

    private Map<String, Object> send(UUID sender, Map<String, Object> body) {
        var users = jdbc.queryForList("""
                SELECT u.id FROM app_user u JOIN user_role ur ON ur.user_id=u.id
                JOIN app_role r ON r.id=ur.role_id WHERE u.status='ACTIVE' AND r.code='RESIDENT'
                """, UUID.class);
        rule(!users.isEmpty(), "Chưa có tài khoản cư dân đang hoạt động để nhận thông báo.");
        UUID id = UUID.randomUUID();
        var now = OffsetDateTime.now(ZoneOffset.UTC);
        jdbc.update("INSERT INTO notice (id, created_by, title, body, notice_type, created_at) VALUES (?,?,?,?,?,?)",
                id, sender, body.get("title"), body.get("body"), body.get("noticeType"), now);
        jdbc.batchUpdate("INSERT INTO notice_recipient (id, notice_id, user_id, sent_at) VALUES (?,?,?,?)",
                users, 500, (statement, user) -> {
                    statement.setObject(1, UUID.randomUUID());
                    statement.setObject(2, id);
                    statement.setObject(3, user);
                    statement.setObject(4, now);
                });
        events.publishEvent(new InboxChanged(null));
        return detail(id);
    }

    private Map<String, Object> update(UUID id, Map<String, Object> body) {
        // SprintApi holds the same write lock as send and read, including the version check.
        var current = detail(id);
        if (!current.get("version").equals(body.get("version")))
            throw new ApiException(409, "INVALID_STATE", "Thông báo đã thay đổi. Hãy tải lại lịch sử trước khi sửa.");
        if (List.of("title", "body", "noticeType").stream().allMatch(k -> current.get(k).equals(body.get(k))))
            return current;

        var now = OffsetDateTime.now(ZoneOffset.UTC);
        jdbc.update("UPDATE notice SET title=?, body=?, notice_type=?, updated_at=?, version=version+1 WHERE id=?",
                body.get("title"), body.get("body"), body.get("noticeType"), now, id);
        jdbc.update("UPDATE notice_recipient SET sent_at=?, read_at=NULL WHERE notice_id=?", now, id);
        events.publishEvent(new InboxChanged(null));
        return detail(id);
    }

    private static final String HISTORY = """
            SELECT n.*,
                (SELECT COUNT(*) FROM notice_recipient r WHERE r.notice_id=n.id) AS recipient_count,
                (SELECT COUNT(r.read_at) FROM notice_recipient r WHERE r.notice_id=n.id) AS read_count
            FROM notice n
            """;
    private static final String INBOX_FROM = """
            FROM notice_recipient r JOIN notice n ON n.id=r.notice_id WHERE r.user_id=?
            """;
    private static final String INBOX = "SELECT r.*, n.title, n.body, n.notice_type, n.version, n.updated_at " + INBOX_FROM;

    private Map<String, Object> detail(UUID id) {
        var rows = jdbc.query(HISTORY + " WHERE n.id=?", this::notice, id);
        if (rows.isEmpty()) throw missing();
        return rows.getFirst();
    }

    private Map<String, Object> list(HttpServletRequest request, boolean history, UUID user) {
        int page = Integer.parseInt(Objects.requireNonNullElse(request.getParameter("page"), "0"));
        int size = Integer.parseInt(Objects.requireNonNullElse(request.getParameter("size"), "20"));
        var args = new ArrayList<Object>();
        String filter = history ? " WHERE 1=1" : "";
        if (!history) {
            args.add(user);
            if (Boolean.parseBoolean(request.getParameter("unread"))) filter += " AND r.read_at IS NULL";
        }
        String search = request.getParameter("q");
        if (search != null && !search.isBlank()) {
            filter += " AND LOWER(n.title) LIKE LOWER(?) ESCAPE '!'";
            args.add("%" + search.trim().replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%");
        }
        String from = history ? "FROM notice n" : INBOX_FROM;
        long total = jdbc.queryForObject("SELECT COUNT(*) " + from + filter, Long.class, args.toArray());
        String order = history ? " ORDER BY COALESCE(n.updated_at, n.created_at) DESC, n.id DESC" : " ORDER BY r.sent_at DESC, r.id DESC";
        args.add(size);
        args.add((long) page * size);
        RowMapper<Map<String, Object>> mapper = history ? this::notice : this::recipient;
        var rows = jdbc.query((history ? HISTORY : INBOX) + filter + order + " LIMIT ? OFFSET ?", mapper, args.toArray());
        return map("content", rows, "page", page, "size", size, "totalElements", total,
                "totalPages", (total + size - 1) / size);
    }

    private Map<String, Object> summary(UUID user) {
        // Edits of unread notices change neither count. Each delivery or revision
        // increments this user's version sum, including while they are offline.
        return jdbc.queryForObject("""
                SELECT COUNT(*) AS total, COUNT(*) - COUNT(r.read_at) AS unread, COALESCE(SUM(n.version), 0) AS revision
                """ + INBOX_FROM, (rs, i) -> map("total", rs.getLong("total"), "unread", rs.getLong("unread"),
                        "revision", rs.getLong("revision")), user);
    }

    private Map<String, Object> read(UUID user, UUID id, String version) {
        int changed = jdbc.update("""
                UPDATE notice_recipient SET read_at=CURRENT_TIMESTAMP WHERE user_id=? AND id=? AND read_at IS NULL
                """, user, id);
        var rows = jdbc.query(INBOX + " AND r.id=?", this::recipient, user, id);
        if (rows.isEmpty()) throw missing();
        // A late read of the previous content must roll back, leaving the edit unread.
        if (version != null && !version.equals(text(rows.getFirst(), "version")))
            throw new ApiException(409, "INVALID_STATE", "Tin đã được cập nhật. Vui lòng mở lại để đọc bản mới.");
        if (changed > 0) events.publishEvent(new InboxChanged(user.toString()));
        return rows.getFirst();
    }

    private Map<String, Object> readAll(UUID user, String revision) {
        if (revision != null && !revision.equals(text(summary(user), "revision")))
            throw new ApiException(409, "INVALID_STATE", "Hộp thư vừa thay đổi. Hãy kiểm tra thông báo mới trước khi đánh dấu tất cả.");
        int changed = jdbc.update("UPDATE notice_recipient SET read_at=CURRENT_TIMESTAMP WHERE user_id=? AND read_at IS NULL", user);
        if (changed > 0) events.publishEvent(new InboxChanged(user.toString()));
        return summary(user);
    }

    private Map<String, Object> notice(ResultSet rs, int index) throws SQLException {
        return map("id", rs.getString("id"), "createdBy", rs.getString("created_by"),
                "version", rs.getInt("version"), "updatedAt", timestamp(rs, "updated_at"),
                "title", rs.getString("title"), "body", rs.getString("body"), "noticeType", rs.getString("notice_type"),
                "createdAt", timestamp(rs, "created_at"), "recipientCount", rs.getLong("recipient_count"),
                "readCount", rs.getLong("read_count"));
    }

    private Map<String, Object> recipient(ResultSet rs, int index) throws SQLException {
        return map("id", rs.getString("id"), "noticeId", rs.getString("notice_id"), "userId", rs.getString("user_id"),
                "version", rs.getInt("version"), "updatedAt", timestamp(rs, "updated_at"),
                "title", rs.getString("title"), "body", rs.getString("body"), "noticeType", rs.getString("notice_type"),
                "channel", "IN_APP", "deliveryStatus", "SENT", "sentAt", timestamp(rs, "sent_at"),
                "readAt", timestamp(rs, "read_at"), "attempts", 1, "nextRetryAt", null, "providerMessageId", null);
    }

    private static String timestamp(ResultSet rs, String column) throws SQLException {
        var value = rs.getObject(column, OffsetDateTime.class);
        return value == null ? null : value.toInstant().toString();
    }
}
