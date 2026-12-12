package com.bluemoon.backend.api;

import java.util.List;
import java.util.Map;

public class ApiException extends RuntimeException {
    private final int status;
    private final String code;
    private final List<Map<String, Object>> details;
    public ApiException(int status, String code, String message) {
        this(status, code, message, List.of());
    }
    /** Details carry one {field, message} entry per problem, e.g. each failing row of an import. */
    public ApiException(int status, String code, String message, List<Map<String, Object>> details) {
        super(message); this.status = status; this.code = code; this.details = List.copyOf(details);
    }
    public int status() { return status; }
    public String code() { return code; }
    public List<Map<String, Object>> details() { return details; }
    public static ApiException bad(String message) { return new ApiException(400, "INVALID_REQUEST", message); }
    public static ApiException missing() { return new ApiException(404, "RESOURCE_NOT_FOUND", "Không tìm thấy dữ liệu."); }
    public static void rule(boolean condition, String message) {
        if (!condition) throw new ApiException(422, "BUSINESS_RULE_VIOLATION", message);
    }
    public static void state(boolean condition) {
        if (!condition) throw new ApiException(409, "INVALID_STATE", "Trạng thái không cho phép thao tác.");
    }
}
