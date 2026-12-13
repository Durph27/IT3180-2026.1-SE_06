package com.bluemoon.backend.api;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/** HTTP bindings in the generated thin-binding style (tools/sync_sprint1_contract.py is missing); business logic lives in services. */
@RestController
@RequestMapping("/api")
public class TicketController {
    private final SprintApi api;
    public TicketController(SprintApi api) { this.api = api; }

    @RequestMapping(value = "/tickets", method = RequestMethod.GET)
    public ResponseEntity<?> get_tickets(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("GET /tickets", path, query, body, request);
    }

    @RequestMapping(value = "/tickets", method = RequestMethod.POST)
    public ResponseEntity<?> post_tickets(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("POST /tickets", path, query, body, request);
    }

    @RequestMapping(value = "/tickets/{id}", method = RequestMethod.GET)
    public ResponseEntity<?> get_tickets_by_id(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("GET /tickets/{id}", path, query, body, request);
    }

    @RequestMapping(value = "/tickets/{id}/assignee", method = RequestMethod.PUT)
    public ResponseEntity<?> put_tickets_by_id_assignee(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("PUT /tickets/{id}/assignee", path, query, body, request);
    }

    @RequestMapping(value = "/tickets/{id}/updates", method = RequestMethod.GET)
    public ResponseEntity<?> get_tickets_by_id_updates(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("GET /tickets/{id}/updates", path, query, body, request);
    }

    @RequestMapping(value = "/tickets/{id}/updates", method = RequestMethod.POST)
    public ResponseEntity<?> post_tickets_by_id_updates(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("POST /tickets/{id}/updates", path, query, body, request);
    }

    @RequestMapping(value = "/tickets/{id}/attachments/{attachmentId}", method = RequestMethod.GET)
    public ResponseEntity<?> get_tickets_by_id_attachments_by_attachmentId(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("GET /tickets/{id}/attachments/{attachmentId}", path, query, body, request);
    }
}
