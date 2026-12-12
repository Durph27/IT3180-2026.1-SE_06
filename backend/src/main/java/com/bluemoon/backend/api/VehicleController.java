package com.bluemoon.backend.api;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/** HTTP bindings in the generated style of tools/sync_sprint1_contract.py; business logic lives in services. */
@RestController
@RequestMapping("/api")
public class VehicleController {
    private final SprintApi api;
    public VehicleController(SprintApi api) { this.api = api; }

    @RequestMapping(value = "/vehicles", method = RequestMethod.GET)
    public ResponseEntity<?> get_vehicles(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("GET /vehicles", path, query, body, request);
    }

    @RequestMapping(value = "/vehicles", method = RequestMethod.POST)
    public ResponseEntity<?> post_vehicles(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("POST /vehicles", path, query, body, request);
    }

    @RequestMapping(value = "/vehicles/{id}", method = RequestMethod.GET)
    public ResponseEntity<?> get_vehicles_by_id(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("GET /vehicles/{id}", path, query, body, request);
    }

    @RequestMapping(value = "/vehicles/{id}", method = RequestMethod.PATCH)
    public ResponseEntity<?> patch_vehicles_by_id(@PathVariable Map<String, String> path,
            @RequestParam Map<String, String> query, @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        return api.execute("PATCH /vehicles/{id}", path, query, body, request);
    }
}
