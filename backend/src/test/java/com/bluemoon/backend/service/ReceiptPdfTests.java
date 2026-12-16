package com.bluemoon.backend.service;

import java.awt.image.BufferedImage;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import javax.imageio.ImageIO;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.rendering.PDFRenderer;
import org.apache.pdfbox.text.PDFTextStripper;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class ReceiptPdfTests {

    private final ReceiptPdf pdf = new ReceiptPdf("");

    private static Map<String, Object> sampleReceipt(String receiptNo, String paymentNo, List<Map<String, Object>> allocations, String total) {
        Map<String, Object> snapshot = new LinkedHashMap<>();
        snapshot.put("schemaVersion", 1);
        snapshot.put("receiptNo", receiptNo);
        snapshot.put("paymentNo", paymentNo);
        snapshot.put("householdCode", "HH-A1205");
        snapshot.put("apartmentCodes", List.of("A-1205"));
        snapshot.put("payerDisplayName", "Nguyễn Thị Minh Anh");
        snapshot.put("channel", "CASH");
        snapshot.put("amount", total);
        snapshot.put("currency", "VND");
        snapshot.put("paidAt", "2026-12-16T01:30:00Z");
        snapshot.put("issuedAt", "2026-12-16T01:30:05Z");
        snapshot.put("recordedByDisplayName", "Trần Quốc Bảo (Kế toán)");
        snapshot.put("allocations", allocations);

        Map<String, Object> receipt = new LinkedHashMap<>();
        receipt.put("id", "11111111-1111-1111-1111-111111111111");
        receipt.put("receiptNo", receiptNo);
        receipt.put("issuedAt", "2026-12-16T01:30:05Z");
        receipt.put("snapshot", snapshot);
        return receipt;
    }

    @Test
    void normalReceiptPdfFormatsLayoutVietnameseAndLongCodes() throws Exception {
        String longReceiptNo = "REC7b4c2d1e-9f01-4a2b-8c3d-5e6f7a8b9c0d";
        String longPaymentNo = "PAY1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d";
        var allocations = List.<Map<String, Object>>of(
                Map.of("description", "Phí quản lý vận hành chung cư tháng 12/2026", "amount", "350000.00"),
                Map.of("description", "Phí gửi xe máy (29B1-123.45)", "amount", "150000.00")
        );
        byte[] bytes = pdf.render(sampleReceipt(longReceiptNo, longPaymentNo, allocations, "500000.00"), false);

        try (var doc = Loader.loadPDF(bytes)) {
            assertThat(doc.getNumberOfPages()).isEqualTo(1);
            String text = new PDFTextStripper().getText(doc);
            assertThat(text).contains(
                    "BAN QUẢN LÝ TÒA NHÀ BLUEMOON",
                    "BIÊN LAI THU TIỀN",
                    "Nguyễn Thị Minh Anh",
                    "Tiền mặt",
                    "500.000 VND",
                    "Năm trăm nghìn đồng chẵn",
                    "Phí quản lý vận hành chung cư tháng 12/2026",
                    "Trang 1 / 1"
            );
            renderPreviewIfRequested(doc, "receipt-normal");
        }
    }

    @Test
    void voidedReceiptPdfIncludesVoidNoticeAndWatermark() throws Exception {
        var allocations = List.<Map<String, Object>>of(
                Map.of("description", "Phí bảo trì thang máy tháng 12/2026", "amount", "250000.00")
        );
        byte[] bytes = pdf.render(sampleReceipt("REC-261216-ABCD1234", "PAY-261216-EF567890", allocations, "250000.00"), true);

        try (var doc = Loader.loadPDF(bytes)) {
            assertThat(doc.getNumberOfPages()).isEqualTo(1);
            String text = new PDFTextStripper().getText(doc);
            assertThat(text).contains(
                    "BIÊN LAI THU TIỀN — HỦY",
                    "HỦY — Chứng từ không có giá trị ghi nhận thu",
                    "Đã hủy",
                    "250.000 VND"
            );
            renderPreviewIfRequested(doc, "receipt-voided");
        }
    }

    @Test
    void longAllocationListPaginatesCleanlyAcrossPages() throws Exception {
        List<Map<String, Object>> many = new ArrayList<>();
        for (int i = 1; i <= 25; i++) {
            many.add(Map.of(
                    "description", "Khoản thu dịch vụ định kỳ số " + i + " — Chung cư BlueMoon",
                    "amount", "100000.00"
            ));
        }
        byte[] bytes = pdf.render(sampleReceipt("REC-261216-PAGE0001", "PAY-261216-PAGE0001", many, "2500000.00"), false);

        try (var doc = Loader.loadPDF(bytes)) {
            assertThat(doc.getNumberOfPages()).isGreaterThanOrEqualTo(2);
            String text = new PDFTextStripper().getText(doc);
            assertThat(text).contains(
                    "Khoản thu dịch vụ định kỳ số 1",
                    "Khoản thu dịch vụ định kỳ số 25",
                    "2.500.000 VND",
                    "Hai triệu năm trăm nghìn đồng chẵn",
                    "Trang 1 /",
                    "Trang 2 /"
            );
        }
    }

    private static void renderPreviewIfRequested(org.apache.pdfbox.pdmodel.PDDocument doc, String prefix) throws Exception {
        String dir = System.getProperty("receipt.preview.dir");
        if (dir == null || dir.isBlank()) return;
        Path outDir = Path.of(dir);
        Files.createDirectories(outDir);
        var renderer = new PDFRenderer(doc);
        for (int i = 0; i < doc.getNumberOfPages(); i++) {
            BufferedImage image = renderer.renderImageWithDPI(i, 150);
            ImageIO.write(image, "png", outDir.resolve(prefix + "-p" + (i + 1) + ".png").toFile());
        }
    }
}
