package com.bluemoon.backend.service;

import com.bluemoon.backend.api.*;
import com.bluemoon.backend.repository.DomainStore;
import com.bluemoon.backend.security.Actor;
import com.bluemoon.backend.security.IdentityService;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Service;
import static com.bluemoon.backend.api.Values.*;
import static com.bluemoon.backend.api.ApiException.*;

/**
 * Resident tickets (US17-US19) and data-correction requests (US04).
 * <p>Status flow: OPEN → IN_PROGRESS → RESOLVED → CLOSED, with REJECTED reachable from OPEN or IN_PROGRESS
 * and RESOLVED reopenable to IN_PROGRESS. CLOSED and REJECTED are final. Only holders of
 * {@code ticket.handle} move a ticket forward; residents may comment or close a RESOLVED ticket.
 */
@Service
public class TicketService implements FeatureHandler {
    static final int MAX_FILE_BYTES = 5 * 1024 * 1024;
    private static final Set<String> FINAL = Set.of("CLOSED", "REJECTED");
    private static final Map<String, Set<String>> HANDLER_MOVES = Map.of(
            "OPEN", Set.of("IN_PROGRESS", "REJECTED"),
            "IN_PROGRESS", Set.of("RESOLVED", "REJECTED"),
            "RESOLVED", Set.of("IN_PROGRESS", "CLOSED"));

    private final DomainStore db;
    private final ResourceViews views;
    private final ResidenceService residence;
    private final IdentityService identities;

    public TicketService(DomainStore db, ResourceViews views, ResidenceService residence, IdentityService identities) {
        this.db = db; this.views = views; this.residence = residence; this.identities = identities;
    }

    private record Upload(String fileName, String contentType, byte[] content) { }

    public boolean supports(String path) { return path.startsWith("/tickets"); }

    public Object execute(String method, String path, Map<String, String> ids, Map<String, Object> body,
                          HttpServletRequest request, Actor actor) {
        String id = ids.get("id");
        if (method.equals("GET") && path.endsWith("/attachments/{attachmentId}")) return download(id, ids.get("attachmentId"), actor);
        if (method.equals("POST") && path.equals("/tickets")) return create(body, actor);
        var ticket = views.get("Ticket", id, actor);
        if (path.endsWith("/assignee")) return assign(ticket, body, actor);
        if (method.equals("POST") && path.endsWith("/updates")) return addUpdate(ticket, body, actor);
        throw missing();
    }

    private Map<String, Object> create(Map<String, Object> body, Actor actor) {
        // Out-of-scope households answer 404 so residents cannot probe other households.
        views.get("Household", body.get("householdId"), actor);
        residence.openHousehold(body.get("householdId"));
        var uploads = objects(body.getOrDefault("attachments", List.of())).stream().map(this::decode).toList();
        String now = Instant.now().toString();
        var ticket = db.insert("Ticket", map("householdId", body.get("householdId"), "createdBy", actor.id(), "assignedTo", null,
                "category", body.get("category"), "title", body.get("title"), "description", body.get("description"),
                "status", "OPEN", "createdAt", now));
        String ticketId = text(ticket, "id");
        logUpdate(ticketId, actor, "OPEN", "Đã tiếp nhận phản ánh.", now);
        for (var upload : uploads) {
            var meta = db.insert("TicketAttachment", map("ticketId", ticketId, "fileName", upload.fileName(),
                    "contentType", upload.contentType(), "sizeBytes", upload.content().length, "uploadedBy", actor.id(), "createdAt", now));
            db.jdbc().update("INSERT INTO ticket_attachment_content (attachment_id, content) VALUES (?, ?)",
                    UUID.fromString(text(meta, "id")), upload.content());
        }
        return views.get("Ticket", ticketId, actor);
    }

    private Map<String, Object> assign(Map<String, Object> ticket, Map<String, Object> body, Actor actor) {
        String status = text(ticket, "status");
        state(!FINAL.contains(status));
        Object target = body.get("assignedTo");
        String comment = "Đã bỏ phân công.";
        if (target != null) {
            var users = db.where("AppUser", "id", target);
            rule(!users.isEmpty() && "ACTIVE".equals(users.getFirst().get("status"))
                    && identities.actor(target.toString()).can("ticket.handle"),
                    "Người được phân công phải là tài khoản đang hoạt động có quyền xử lý phản ánh.");
            comment = "Đã phân công cho " + text(users.getFirst(), "displayName") + ".";
        }
        var changes = map("assignedTo", target);
        if (target != null && "OPEN".equals(status)) {
            status = "IN_PROGRESS";
            changes.put("status", status);
        }
        db.update("Ticket", text(ticket, "id"), changes);
        logUpdate(text(ticket, "id"), actor, status, comment, Instant.now().toString());
        return views.get("Ticket", text(ticket, "id"), actor);
    }

    private Map<String, Object> addUpdate(Map<String, Object> ticket, Map<String, Object> body, Actor actor) {
        String from = text(ticket, "status"), to = text(body, "newStatus");
        state(!FINAL.contains(from));
        if (!from.equals(to)) {
            if (actor.can("ticket.handle")) state(HANDLER_MOVES.getOrDefault(from, Set.of()).contains(to));
            else rule("RESOLVED".equals(from) && "CLOSED".equals(to),
                    "Cư dân chỉ được bình luận hoặc xác nhận đóng phản ánh đã giải quyết.");
            var changes = map("status", to);
            // Accepting an unassigned ticket means the handler takes it on.
            if ("IN_PROGRESS".equals(to) && ticket.get("assignedTo") == null) changes.put("assignedTo", actor.id());
            db.update("Ticket", text(ticket, "id"), changes);
        }
        return logUpdate(text(ticket, "id"), actor, to, text(body, "comment"), Instant.now().toString());
    }

    private Map<String, Object> logUpdate(String ticketId, Actor actor, String status, String comment, String at) {
        return db.insert("TicketUpdate", map("ticketId", ticketId, "updatedBy", actor.id(), "newStatus", status,
                "comment", comment, "createdAt", at));
    }

    private FileDownload download(String ticketId, String attachmentId, Actor actor) {
        views.get("Ticket", ticketId, actor);
        var rows = db.where("TicketAttachment", "id", attachmentId);
        if (rows.isEmpty() || !ticketId.equals(text(rows.getFirst(), "ticketId"))) throw missing();
        var meta = rows.getFirst();
        byte[] content = db.jdbc().queryForObject("SELECT content FROM ticket_attachment_content WHERE attachment_id=?",
                byte[].class, UUID.fromString(attachmentId));
        return new FileDownload(content, text(meta, "contentType"), text(meta, "fileName"));
    }

    private Upload decode(Map<String, Object> file) {
        byte[] content;
        try {
            content = Base64.getDecoder().decode(text(file, "dataBase64"));
        } catch (IllegalArgumentException e) {
            throw bad("attachments[].dataBase64 không phải base64 hợp lệ.");
        }
        rule(content.length > 0 && content.length <= MAX_FILE_BYTES, "Mỗi file minh chứng tối đa 5 MB.");
        String type = text(file, "contentType");
        rule(matchesSignature(content, type), "Nội dung file \"" + cleanName(text(file, "fileName")) + "\" không đúng định dạng đã khai báo.");
        return new Upload(cleanName(text(file, "fileName")), type, content);
    }

    /** The declared type must match the file's magic bytes, so a renamed HTML or SVG is never served back. */
    static boolean matchesSignature(byte[] c, String type) {
        return switch (type) {
            case "image/jpeg" -> starts(c, 0, 0xFF, 0xD8, 0xFF);
            case "image/png" -> starts(c, 0, 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A);
            case "image/webp" -> starts(c, 0, 'R', 'I', 'F', 'F') && starts(c, 8, 'W', 'E', 'B', 'P');
            case "application/pdf" -> starts(c, 0, '%', 'P', 'D', 'F', '-');
            default -> false;
        };
    }

    private static boolean starts(byte[] content, int offset, int... expected) {
        if (content.length < offset + expected.length) return false;
        for (int i = 0; i < expected.length; i++) if ((content[offset + i] & 0xFF) != expected[i]) return false;
        return true;
    }

    static String cleanName(String raw) {
        String name = raw.substring(Math.max(raw.lastIndexOf('/'), raw.lastIndexOf('\\')) + 1)
                .replaceAll("[\\p{Cntrl}\"]", "").strip();
        if (name.isEmpty()) name = "minh-chung";
        while (name.getBytes(StandardCharsets.UTF_8).length > 255) name = name.substring(0, name.length() - 1);
        return name;
    }
}
