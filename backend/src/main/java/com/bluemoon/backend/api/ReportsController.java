package com.bluemoon.backend.api;

import com.bluemoon.backend.security.Actor;
import com.bluemoon.backend.security.IdentityService;
import com.bluemoon.backend.service.ReportService;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.UUID;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/reports")
public class ReportsController {
    private static final MediaType TEXT_CSV_UTF8 = new MediaType("text", "csv", StandardCharsets.UTF_8);

    private final ReportService reports;
    private final IdentityService identities;

    public ReportsController(ReportService reports, IdentityService identities) {
        this.reports = reports;
        this.identities = identities;
    }

    @GetMapping("/revenue")
    public ResponseEntity<?> getRevenue(
            @RequestParam String from,
            @RequestParam String to,
            HttpServletRequest request) {
        requirePermission(request, "report.revenue");
        return ResponseEntity.ok(reports.revenue(parseDate(from, "from"), parseDate(to, "to")));
    }

    @GetMapping("/revenue/export")
    public ResponseEntity<byte[]> exportRevenue(
            @RequestParam String from,
            @RequestParam String to,
            HttpServletRequest request) {
        requirePermission(request, "report.export", "report.revenue");
        byte[] csv = reports.exportRevenueCsv(parseDate(from, "from"), parseDate(to, "to"));
        return csvResponse("bao-cao-doanh-thu-" + from + "-" + to + ".csv", csv);
    }

    @GetMapping("/debts")
    public ResponseEntity<?> getDebts(
            @RequestParam(required = false) String periodId,
            @RequestParam(required = false) String householdId,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) String sort,
            HttpServletRequest request) {
        requirePermission(request, "report.debts");
        return ResponseEntity.ok(reports.debts(parseUuid(periodId, "periodId"), parseUuid(householdId, "householdId"), page, size, sort));
    }

    @GetMapping("/debts/export")
    public ResponseEntity<byte[]> exportDebts(
            @RequestParam(required = false) String periodId,
            @RequestParam(required = false) String householdId,
            HttpServletRequest request) {
        requirePermission(request, "report.export", "report.debts");
        byte[] csv = reports.exportDebtsCsv(parseUuid(periodId, "periodId"), parseUuid(householdId, "householdId"));
        return csvResponse("bao-cao-cong-no.csv", csv);
    }

    @GetMapping("/contributions")
    public ResponseEntity<?> getContributions(
            @RequestParam(required = false) String campaignId,
            @RequestParam(required = false) String householdId,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) String sort,
            HttpServletRequest request) {
        requirePermission(request, "report.contributions");
        return ResponseEntity.ok(reports.contributions(parseUuid(campaignId, "campaignId"), parseUuid(householdId, "householdId"), page, size, sort));
    }

    @GetMapping("/contributions/export")
    public ResponseEntity<byte[]> exportContributions(
            @RequestParam(required = false) String campaignId,
            @RequestParam(required = false) String householdId,
            HttpServletRequest request) {
        requirePermission(request, "report.export", "report.contributions");
        byte[] csv = reports.exportContributionsCsv(parseUuid(campaignId, "campaignId"), parseUuid(householdId, "householdId"));
        return csvResponse("bao-cao-dong-gop.csv", csv);
    }

    @GetMapping("/collections")
    public ResponseEntity<?> getCollections(
            @RequestParam(required = false) String providerId,
            @RequestParam(required = false) String periodId,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) String sort,
            HttpServletRequest request) {
        requirePermission(request, "report.collections");
        return ResponseEntity.ok(reports.collections(parseUuid(providerId, "providerId"), parseUuid(periodId, "periodId"), page, size, sort));
    }

    @GetMapping("/collections/export")
    public ResponseEntity<byte[]> exportCollections(
            @RequestParam(required = false) String providerId,
            @RequestParam(required = false) String periodId,
            HttpServletRequest request) {
        requirePermission(request, "report.export", "report.collections");
        byte[] csv = reports.exportCollectionsCsv(parseUuid(providerId, "providerId"), parseUuid(periodId, "periodId"));
        return csvResponse("bao-cao-thu-ho.csv", csv);
    }

    private void requirePermission(HttpServletRequest request, String... permissions) {
        Actor actor = identities.actor(((Actor) request.getAttribute("actor")).id());
        for (String p : permissions) {
            if (!actor.can(p)) {
                throw new ApiException(403, "PERMISSION_DENIED", "Bạn không có quyền truy cập báo cáo này.");
            }
        }
    }

    private static LocalDate parseDate(String raw, String field) {
        try {
            return LocalDate.parse(raw);
        } catch (DateTimeParseException | NullPointerException e) {
            throw ApiException.bad(field + " phải có định dạng YYYY-MM-DD.");
        }
    }

    private static String parseUuid(String raw, String field) {
        if (raw == null || raw.isBlank()) return null;
        try {
            return UUID.fromString(raw).toString();
        } catch (IllegalArgumentException e) {
            throw ApiException.bad(field + " phải là UUID hợp lệ.");
        }
    }

    private static ResponseEntity<byte[]> csvResponse(String filename, byte[] body) {
        return ResponseEntity.ok()
                .contentType(TEXT_CSV_UTF8)
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(filename, StandardCharsets.UTF_8).build().toString())
                .body(body);
    }
}
