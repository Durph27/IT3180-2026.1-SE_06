package com.bluemoon.backend.api;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/** HTTP bindings in the generated style of tools/sync_sprint1_contract.py; business logic lives in services. */
@RestController
@RequestMapping("/api")
public class UtilityController {
    private final SprintApi api;
    public UtilityController(SprintApi api) { this.api = api; }

    @RequestMapping(value = "/providers", method = RequestMethod.GET)
    public ResponseEntity<?> get_providers(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("GET /providers", path, query, body, request);
    }
    @RequestMapping(value = "/providers", method = RequestMethod.POST)
    public ResponseEntity<?> post_providers(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("POST /providers", path, query, body, request);
    }
    @RequestMapping(value = "/providers/{id}", method = RequestMethod.GET)
    public ResponseEntity<?> get_providers_by_id(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("GET /providers/{id}", path, query, body, request);
    }
    @RequestMapping(value = "/providers/{id}", method = RequestMethod.PATCH)
    public ResponseEntity<?> patch_providers_by_id(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("PATCH /providers/{id}", path, query, body, request);
    }
    @RequestMapping(value = "/service-subscriptions", method = RequestMethod.GET)
    public ResponseEntity<?> get_service_subscriptions(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("GET /service-subscriptions", path, query, body, request);
    }
    @RequestMapping(value = "/service-subscriptions", method = RequestMethod.POST)
    public ResponseEntity<?> post_service_subscriptions(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("POST /service-subscriptions", path, query, body, request);
    }
    @RequestMapping(value = "/service-subscriptions/{id}", method = RequestMethod.GET)
    public ResponseEntity<?> get_service_subscriptions_by_id(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("GET /service-subscriptions/{id}", path, query, body, request);
    }
    @RequestMapping(value = "/service-subscriptions/{id}", method = RequestMethod.PATCH)
    public ResponseEntity<?> patch_service_subscriptions_by_id(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("PATCH /service-subscriptions/{id}", path, query, body, request);
    }
    @RequestMapping(value = "/utility-bills", method = RequestMethod.GET)
    public ResponseEntity<?> get_utility_bills(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("GET /utility-bills", path, query, body, request);
    }
    @RequestMapping(value = "/utility-bills", method = RequestMethod.POST)
    public ResponseEntity<?> post_utility_bills(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("POST /utility-bills", path, query, body, request);
    }
    @RequestMapping(value = "/utility-bills/{id}", method = RequestMethod.GET)
    public ResponseEntity<?> get_utility_bills_by_id(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("GET /utility-bills/{id}", path, query, body, request);
    }
    @RequestMapping(value = "/utility-bills/import", method = RequestMethod.POST)
    public ResponseEntity<?> post_utility_bills_import(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("POST /utility-bills/import", path, query, body, request);
    }
    @RequestMapping(value = "/reconciliations", method = RequestMethod.GET)
    public ResponseEntity<?> get_reconciliations(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("GET /reconciliations", path, query, body, request);
    }
    @RequestMapping(value = "/reconciliations", method = RequestMethod.POST)
    public ResponseEntity<?> post_reconciliations(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("POST /reconciliations", path, query, body, request);
    }
    @RequestMapping(value = "/reconciliations/{id}", method = RequestMethod.GET)
    public ResponseEntity<?> get_reconciliations_by_id(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("GET /reconciliations/{id}", path, query, body, request);
    }
    @RequestMapping(value = "/reconciliations/{id}/items/{itemId}", method = RequestMethod.PATCH)
    public ResponseEntity<?> patch_reconciliations_by_id_items_by_itemId(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("PATCH /reconciliations/{id}/items/{itemId}", path, query, body, request);
    }
    @RequestMapping(value = "/reconciliations/{id}/remit-collected", method = RequestMethod.POST)
    public ResponseEntity<?> post_reconciliations_by_id_remit_collected(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("POST /reconciliations/{id}/remit-collected", path, query, body, request);
    }

    @RequestMapping(value = "/reconciliations/{id}/confirm", method = RequestMethod.POST)
    public ResponseEntity<?> post_reconciliations_by_id_confirm(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("POST /reconciliations/{id}/confirm", path, query, body, request);
    }
}
