package com.bluemoon.backend.service;

import com.bluemoon.backend.api.ApiException;

import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.math.RoundingMode;
import java.nio.file.Files;
import java.nio.file.Path;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;

import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDType0Font;
import org.apache.pdfbox.pdmodel.graphics.state.PDExtendedGraphicsState;
import org.apache.pdfbox.util.Matrix;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import static com.bluemoon.backend.api.Values.decimal;
import static com.bluemoon.backend.api.Values.object;
import static com.bluemoon.backend.api.Values.objects;

@Service
public class ReceiptPdf {
    private static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final DateTimeFormatter VN_DATE_TIME = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm");

    private static final float MARGIN_X = 44f;
    private static final float PAGE_W = PDRectangle.A4.getWidth();
    private static final float PAGE_H = PDRectangle.A4.getHeight();
    private static final float CONTENT_W = PAGE_W - 2 * MARGIN_X;
    private static final float FOOTER_LINE_Y = 42f;
    private static final float FOOTER_TEXT_Y = 27f;
    private static final float MIN_BODY_Y = 62f;

    private static final Color NAVY = new Color(30, 58, 138);
    private static final Color CRIMSON = new Color(185, 28, 28);
    private static final Color CRIMSON_BG = new Color(254, 242, 242);
    private static final Color SLATE_900 = new Color(15, 23, 42);
    private static final Color SLATE_700 = new Color(51, 65, 85);
    private static final Color SLATE_500 = new Color(100, 116, 139);
    private static final Color SLATE_300 = new Color(203, 213, 225);
    private static final Color SLATE_200 = new Color(226, 232, 240);
    private static final Color SLATE_100 = new Color(241, 245, 249);
    private static final Color SLATE_50 = new Color(248, 250, 252);
    private static final Color BLUE_50 = new Color(239, 246, 255);
    private static final Color EMERALD_700 = new Color(4, 120, 87);
    private static final Color WHITE = Color.WHITE;

    private static final String[] DIGITS = {
            "không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"
    };
    private static final String[] UNITS = {
            "", "nghìn", "triệu", "tỷ", "nghìn tỷ", "triệu tỷ"
    };

    private final String configuredFont;

    public ReceiptPdf(@Value("${app.pdf.font:}") String font) {
        this.configuredFont = font;
    }

    public byte[] render(Map<String, Object> receipt, boolean voided) {
        Path regularFontPath = resolveRegularFontPath();
        try (var doc = new PDDocument(); var output = new ByteArrayOutputStream()) {
            PDType0Font regular = loadFont(doc, regularFontPath);
            PDType0Font bold = loadOptionalFont(doc, resolveBoldFontCandidates(regularFontPath), regular);
            PDType0Font italic = loadOptionalFont(doc, resolveItalicFontCandidates(regularFontPath), regular);

            var snapshot = object(receipt.get("snapshot"));
            String receiptNo = str(snapshot.get("receiptNo"), str(receipt.get("receiptNo"), "—"));
            String paymentNo = str(snapshot.get("paymentNo"), "—");
            String householdCode = str(snapshot.get("householdCode"), "—");
            List<String> aptList = extractStringList(snapshot.get("apartmentCodes"));
            String apartmentText = aptList.isEmpty() ? "—" : String.join(", ", aptList);
            String payerName = str(snapshot.get("payerDisplayName"), "—");
            String recordedBy = str(snapshot.get("recordedByDisplayName"), "Ban Quản Lý");
            String paidAtText = formatDateTimeVn(snapshot.get("paidAt"));
            String issuedAtText = formatDateTimeVn(firstNonNull(snapshot.get("issuedAt"), receipt.get("issuedAt")));
            String channelText = channelLabel(snapshot.get("channel"));
            String totalVnd = formatVnd(snapshot.get("amount"));
            String amountWords = numberToVietnameseWords(snapshot.get("amount"));
            String statusText = voided ? "Đã hủy" : "Đã ghi sổ";
            String signatureDateLine = formatSignatureDate(firstNonNull(snapshot.get("issuedAt"), receipt.get("issuedAt"), snapshot.get("paidAt")));
            List<Map<String, Object>> allocations = objects(snapshot.get("allocations"));

            Color accent = voided ? CRIMSON : NAVY;

            var ctx = new PdfCursor(doc, regular, bold, italic, voided, receiptNo);
            ctx.newPage(false);

            // Top accent bar
            fillRect(ctx.stream, 0, PAGE_H - 6f, PAGE_W, 6f, accent);
            ctx.y = PAGE_H - 30f;

            // Institutional header (2 columns)
            float leftHeaderTop = ctx.y;
            drawText(ctx.stream, bold, 10.5f, accent, MARGIN_X, leftHeaderTop, "BAN QUẢN LÝ TÒA NHÀ BLUEMOON");
            drawText(ctx.stream, regular, 8.5f, SLATE_500, MARGIN_X, leftHeaderTop - 14f, "Chung cư BlueMoon · Bộ phận Kế toán - Thu phí");

            float rightCenterX = MARGIN_X + CONTENT_W * 0.72f;
            drawCenteredText(ctx.stream, bold, 9.2f, SLATE_900, rightCenterX, leftHeaderTop, "CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM");
            drawCenteredText(ctx.stream, italic, 8.8f, SLATE_700, rightCenterX, leftHeaderTop - 13f, "Độc lập - Tự do - Hạnh phúc");
            drawLine(ctx.stream, rightCenterX - 58f, leftHeaderTop - 18f, rightCenterX + 58f, leftHeaderTop - 18f, SLATE_300, 0.75f);

            ctx.y = leftHeaderTop - 30f;
            drawLine(ctx.stream, MARGIN_X, ctx.y, MARGIN_X + CONTENT_W, ctx.y, SLATE_200, 1f);
            ctx.y -= 24f;

            // Main Document Title
            String title = voided ? "BIÊN LAI THU TIỀN — HỦY" : "BIÊN LAI THU TIỀN";
            drawCenteredText(ctx.stream, bold, 16.5f, voided ? CRIMSON : SLATE_900, PAGE_W / 2f, ctx.y, title);
            ctx.y -= 15f;
            drawCenteredText(ctx.stream, regular, 8.8f, SLATE_500, PAGE_W / 2f, ctx.y, "Chứng từ xác nhận thanh toán phí dịch vụ chung cư");
            ctx.y -= 16f;

            // Document codes card (wrapped cleanly so 39-char legacy IDs never overflow)
            ctx.y = drawDocumentCodesBox(ctx, receiptNo, paymentNo);
            ctx.y -= 10f;

            // Voided warning banner
            if (voided) {
                float bannerH = 26f;
                fillRect(ctx.stream, MARGIN_X, ctx.y - bannerH, CONTENT_W, bannerH, CRIMSON_BG);
                strokeRect(ctx.stream, MARGIN_X, ctx.y - bannerH, CONTENT_W, bannerH, CRIMSON, 1f);
                drawCenteredText(ctx.stream, bold, 9.5f, CRIMSON, PAGE_W / 2f, ctx.y - 16.5f,
                        "HỦY — Chứng từ không có giá trị ghi nhận thu");
                ctx.y -= (bannerH + 10f);
            }

            // Metadata 2-column grid card
            ctx.y = drawMetadataCard(ctx, payerName, householdCode, apartmentText, paidAtText, channelText, issuedAtText, recordedBy, statusText);
            ctx.y -= 14f;

            // Section heading
            drawText(ctx.stream, bold, 9.5f, SLATE_900, MARGIN_X, ctx.y, "CHI TIẾT CÁC KHOẢN THU PHÍ");
            ctx.y -= 8f;

            // Allocations table
            ctx.y = drawAllocationsTable(ctx, allocations, totalVnd, accent);
            ctx.y -= 10f;

            // Amount in words box
            ctx.y = drawAmountInWordsBox(ctx, amountWords);
            ctx.y -= 16f;

            // Signatures block (keep together on page)
            drawSignaturesBlock(ctx, signatureDateLine, payerName, recordedBy);

            ctx.closeCurrentStream();

            // Stamp consistent footer & page numbers across all pages
            int totalPages = doc.getNumberOfPages();
            for (int i = 0; i < totalPages; i++) {
                var page = doc.getPage(i);
                try (var footerStream = new PDPageContentStream(doc, page, PDPageContentStream.AppendMode.APPEND, true, true)) {
                    if (voided) {
                        drawVoidWatermark(footerStream, bold);
                    }
                    drawLine(footerStream, MARGIN_X, FOOTER_LINE_Y, MARGIN_X + CONTENT_W, FOOTER_LINE_Y, SLATE_200, 0.75f);
                    drawText(footerStream, regular, 8f, SLATE_500, MARGIN_X, FOOTER_TEXT_Y,
                            "Hệ thống Quản lý Chung cư BlueMoon · Biên lai điện tử");
                    drawRightText(footerStream, regular, 8f, SLATE_500, MARGIN_X + CONTENT_W, FOOTER_TEXT_Y,
                            "Trang " + (i + 1) + " / " + totalPages);
                }
            }

            doc.save(output);
            return output.toByteArray();
        } catch (IOException | IllegalArgumentException e) {
            throw new ApiException(503, "DEPENDENCY_UNAVAILABLE", "Không thể tạo PDF với font đã cấu hình.");
        }
    }

    private float drawDocumentCodesBox(PdfCursor ctx, String receiptNo, String paymentNo) throws IOException {
        float colGap = 12f;
        float colW = (CONTENT_W - 24f - colGap) / 2f;
        List<String> recLines = wrapText(ctx.bold, 9.5f, receiptNo, colW);
        List<String> payLines = wrapText(ctx.bold, 9.5f, paymentNo, colW);
        int maxLines = Math.max(recLines.size(), payLines.size());
        float boxH = 22f + maxLines * 13f;

        float boxBottom = ctx.y - boxH;
        fillRect(ctx.stream, MARGIN_X, boxBottom, CONTENT_W, boxH, SLATE_50);
        strokeRect(ctx.stream, MARGIN_X, boxBottom, CONTENT_W, boxH, SLATE_200, 0.8f);
        float midX = MARGIN_X + CONTENT_W / 2f;
        drawLine(ctx.stream, midX, boxBottom + 6f, midX, ctx.y - 6f, SLATE_200, 0.75f);

        float leftX = MARGIN_X + 12f;
        float rightX = midX + 12f;
        drawText(ctx.stream, ctx.regular, 7.8f, SLATE_500, leftX, ctx.y - 12f, "SỐ BIÊN LAI");
        drawText(ctx.stream, ctx.regular, 7.8f, SLATE_500, rightX, ctx.y - 12f, "SỐ PHIẾU THU (MÃ GIAO DỊCH)");

        float textY = ctx.y - 25f;
        for (int i = 0; i < recLines.size(); i++) {
            drawText(ctx.stream, ctx.bold, 9.5f, SLATE_900, leftX, textY - i * 13f, recLines.get(i));
        }
        for (int i = 0; i < payLines.size(); i++) {
            drawText(ctx.stream, ctx.bold, 9.5f, SLATE_900, rightX, textY - i * 13f, payLines.get(i));
        }
        return boxBottom;
    }

    private float drawMetadataCard(
            PdfCursor ctx,
            String payerName,
            String householdCode,
            String apartmentText,
            String paidAtText,
            String channelText,
            String issuedAtText,
            String recordedBy,
            String statusText
    ) throws IOException {
        record Pair(String label, String value, Color valueColor) {}
        List<Pair[]> rows = List.of(
                new Pair[]{
                        new Pair("Người nộp tiền", payerName, SLATE_900),
                        new Pair("Hộ gia đình", "Hộ " + householdCode, SLATE_900)
                },
                new Pair[]{
                        new Pair("Căn hộ / Phòng", apartmentText, SLATE_900),
                        new Pair("Ngày thu tiền", paidAtText, SLATE_900)
                },
                new Pair[]{
                        new Pair("Hình thức nộp", channelText, SLATE_900),
                        new Pair("Ngày phát hành", issuedAtText, SLATE_900)
                },
                new Pair[]{
                        new Pair("Người ghi nhận", recordedBy, SLATE_900),
                        new Pair("Trạng thái", statusText, ctx.voided ? CRIMSON : EMERALD_700)
                }
        );

        float halfW = CONTENT_W / 2f;
        float labelW = 86f;
        float valueW = halfW - labelW - 20f;
        float lineH = 12.5f;

        List<Float> rowHeights = new ArrayList<>();
        List<List<String>> leftWrapped = new ArrayList<>();
        List<List<String>> rightWrapped = new ArrayList<>();
        float totalH = 12f;

        for (Pair[] pair : rows) {
            List<String> lLines = wrapText(ctx.bold, 9f, pair[0].value(), valueW);
            List<String> rLines = wrapText(ctx.bold, 9f, pair[1].value(), valueW);
            leftWrapped.add(lLines);
            rightWrapped.add(rLines);
            int maxL = Math.max(lLines.size(), rLines.size());
            float rh = Math.max(18f, maxL * lineH + 6f);
            rowHeights.add(rh);
            totalH += rh;
        }

        float boxBottom = ctx.y - totalH;
        fillRect(ctx.stream, MARGIN_X, boxBottom, CONTENT_W, totalH, SLATE_50);
        strokeRect(ctx.stream, MARGIN_X, boxBottom, CONTENT_W, totalH, SLATE_200, 0.8f);
        drawLine(ctx.stream, MARGIN_X + halfW, boxBottom + 6f, MARGIN_X + halfW, ctx.y - 6f, SLATE_200, 0.75f);

        float rowTop = ctx.y - 8f;
        for (int i = 0; i < rows.size(); i++) {
            Pair[] pair = rows.get(i);
            float rh = rowHeights.get(i);
            float baseY = rowTop - 10f;

            drawText(ctx.stream, ctx.regular, 8.8f, SLATE_500, MARGIN_X + 10f, baseY, pair[0].label() + ":");
            List<String> lLines = leftWrapped.get(i);
            for (int j = 0; j < lLines.size(); j++) {
                drawText(ctx.stream, ctx.bold, 9f, pair[0].valueColor(), MARGIN_X + 10f + labelW, baseY - j * lineH, lLines.get(j));
            }

            float rightStart = MARGIN_X + halfW + 10f;
            drawText(ctx.stream, ctx.regular, 8.8f, SLATE_500, rightStart, baseY, pair[1].label() + ":");
            List<String> rLines = rightWrapped.get(i);
            for (int j = 0; j < rLines.size(); j++) {
                drawText(ctx.stream, ctx.bold, 9f, pair[1].valueColor(), rightStart + labelW, baseY - j * lineH, rLines.get(j));
            }

            rowTop -= rh;
            if (i < rows.size() - 1) {
                drawLine(ctx.stream, MARGIN_X + 8f, rowTop + 2f, MARGIN_X + CONTENT_W - 8f, rowTop + 2f, SLATE_200, 0.4f);
            }
        }
        return boxBottom;
    }

    private float drawAllocationsTable(PdfCursor ctx, List<Map<String, Object>> allocations, String totalVnd, Color accent) throws IOException {
        float colSttW = 38f;
        float colAmtW = 128f;
        float colDescW = CONTENT_W - colSttW - colAmtW;

        ctx.ensureSpace(50f);
        drawTableHeader(ctx, colSttW, colDescW, colAmtW);

        if (allocations.isEmpty()) {
            float emptyH = 26f;
            ctx.ensureSpace(emptyH);
            float rowBottom = ctx.y - emptyH;
            fillRect(ctx.stream, MARGIN_X, rowBottom, CONTENT_W, emptyH, WHITE);
            strokeRect(ctx.stream, MARGIN_X, rowBottom, CONTENT_W, emptyH, SLATE_200, 0.6f);
            drawCenteredText(ctx.stream, ctx.italic, 9f, SLATE_500, MARGIN_X + CONTENT_W / 2f, rowBottom + 9f,
                    "Không có dòng phân bổ chi tiết.");
            ctx.y = rowBottom;
        } else {
            for (int i = 0; i < allocations.size(); i++) {
                var alloc = allocations.get(i);
                String desc = str(alloc.get("description"), "Khoản thu phí");
                String amt = formatVnd(alloc.get("amount"));
                List<String> descLines = wrapText(ctx.regular, 9.2f, desc, colDescW - 16f);
                float rowH = Math.max(24f, descLines.size() * 13f + 10f);

                if (ctx.y - rowH < MIN_BODY_Y) {
                    ctx.newPage(true);
                    drawTableHeader(ctx, colSttW, colDescW, colAmtW);
                }

                float rowBottom = ctx.y - rowH;
                Color bg = (i % 2 == 1) ? SLATE_50 : WHITE;
                fillRect(ctx.stream, MARGIN_X, rowBottom, CONTENT_W, rowH, bg);
                strokeRect(ctx.stream, MARGIN_X, rowBottom, CONTENT_W, rowH, SLATE_200, 0.6f);
                drawLine(ctx.stream, MARGIN_X + colSttW, rowBottom, MARGIN_X + colSttW, ctx.y, SLATE_200, 0.5f);
                drawLine(ctx.stream, MARGIN_X + colSttW + colDescW, rowBottom, MARGIN_X + colSttW + colDescW, ctx.y, SLATE_200, 0.5f);

                float firstLineY = ctx.y - 15f;
                drawCenteredText(ctx.stream, ctx.regular, 9f, SLATE_500, MARGIN_X + colSttW / 2f, firstLineY, String.valueOf(i + 1));
                for (int j = 0; j < descLines.size(); j++) {
                    drawText(ctx.stream, ctx.regular, 9.2f, SLATE_900, MARGIN_X + colSttW + 8f, firstLineY - j * 13f, descLines.get(j));
                }
                drawRightText(ctx.stream, ctx.bold, 9.2f, SLATE_900, MARGIN_X + CONTENT_W - 8f, firstLineY, amt);

                ctx.y = rowBottom;
            }
        }

        // Total summary row
        float totalH = 28f;
        if (ctx.y - totalH < MIN_BODY_Y) {
            ctx.newPage(true);
        }
        float totalBottom = ctx.y - totalH;
        fillRect(ctx.stream, MARGIN_X, totalBottom, CONTENT_W, totalH, ctx.voided ? CRIMSON_BG : BLUE_50);
        strokeRect(ctx.stream, MARGIN_X, totalBottom, CONTENT_W, totalH, accent, 0.9f);
        drawRightText(ctx.stream, ctx.bold, 9.5f, SLATE_700, MARGIN_X + colSttW + colDescW - 10f, totalBottom + 9.5f, "TỔNG CỘNG:");
        drawRightText(ctx.stream, ctx.bold, 11f, accent, MARGIN_X + CONTENT_W - 8f, totalBottom + 9.5f, totalVnd);
        ctx.y = totalBottom;
        return ctx.y;
    }

    private void drawTableHeader(PdfCursor ctx, float colSttW, float colDescW, float colAmtW) throws IOException {
        float headerH = 24f;
        float headerBottom = ctx.y - headerH;
        fillRect(ctx.stream, MARGIN_X, headerBottom, CONTENT_W, headerH, SLATE_100);
        strokeRect(ctx.stream, MARGIN_X, headerBottom, CONTENT_W, headerH, SLATE_300, 0.8f);
        drawLine(ctx.stream, MARGIN_X + colSttW, headerBottom, MARGIN_X + colSttW, ctx.y, SLATE_300, 0.6f);
        drawLine(ctx.stream, MARGIN_X + colSttW + colDescW, headerBottom, MARGIN_X + colSttW + colDescW, ctx.y, SLATE_300, 0.6f);

        float labelY = headerBottom + 8.5f;
        drawCenteredText(ctx.stream, ctx.bold, 8.5f, SLATE_700, MARGIN_X + colSttW / 2f, labelY, "STT");
        drawText(ctx.stream, ctx.bold, 8.5f, SLATE_700, MARGIN_X + colSttW + 8f, labelY, "NỘI DUNG KHOẢN THU");
        drawRightText(ctx.stream, ctx.bold, 8.5f, SLATE_700, MARGIN_X + colSttW + colDescW + colAmtW - 8f, labelY, "SỐ TIỀN (VND)");
        ctx.y = headerBottom;
    }

    private float drawAmountInWordsBox(PdfCursor ctx, String amountWords) throws IOException {
        String fullLine = "Số tiền viết bằng chữ: " + amountWords;
        List<String> lines = wrapText(ctx.italic, 9.2f, fullLine, CONTENT_W - 24f);
        float boxH = Math.max(26f, lines.size() * 13f + 12f);
        if (ctx.y - boxH < MIN_BODY_Y) {
            ctx.newPage(true);
        }
        float boxBottom = ctx.y - boxH;
        fillRect(ctx.stream, MARGIN_X, boxBottom, CONTENT_W, boxH, SLATE_50);
        strokeRect(ctx.stream, MARGIN_X, boxBottom, CONTENT_W, boxH, SLATE_200, 0.7f);
        float textY = ctx.y - 15f;
        for (int i = 0; i < lines.size(); i++) {
            drawText(ctx.stream, ctx.italic, 9.2f, SLATE_700, MARGIN_X + 12f, textY - i * 13f, lines.get(i));
        }
        ctx.y = boxBottom;
        return boxBottom;
    }

    private void drawSignaturesBlock(PdfCursor ctx, String dateLine, String payerName, String recordedBy) throws IOException {
        float blockH = 112f;
        if (ctx.y - blockH < MIN_BODY_Y) {
            ctx.newPage(true);
        }
        drawRightText(ctx.stream, ctx.italic, 8.8f, SLATE_500, MARGIN_X + CONTENT_W - 8f, ctx.y, dateLine);
        float sigHeaderY = ctx.y - 18f;
        float leftCenterX = MARGIN_X + CONTENT_W * 0.25f;
        float rightCenterX = MARGIN_X + CONTENT_W * 0.75f;

        drawCenteredText(ctx.stream, ctx.bold, 9.5f, SLATE_900, leftCenterX, sigHeaderY, "Người nộp tiền");
        drawCenteredText(ctx.stream, ctx.italic, 8.2f, SLATE_500, leftCenterX, sigHeaderY - 12f, "(Ký, ghi rõ họ tên)");
        drawCenteredText(ctx.stream, ctx.bold, 9.5f, SLATE_900, rightCenterX, sigHeaderY, "Người lập phiếu / Kế toán");
        drawCenteredText(ctx.stream, ctx.italic, 8.2f, SLATE_500, rightCenterX, sigHeaderY - 12f, "(Ký, ghi rõ họ tên, đóng dấu)");

        float nameY = sigHeaderY - 68f;
        List<String> payerLines = wrapText(ctx.bold, 9f, payerName, CONTENT_W * 0.44f);
        for (int i = 0; i < payerLines.size(); i++) {
            drawCenteredText(ctx.stream, ctx.bold, 9f, SLATE_900, leftCenterX, nameY - i * 12f, payerLines.get(i));
        }
        List<String> recorderLines = wrapText(ctx.bold, 9f, recordedBy, CONTENT_W * 0.44f);
        for (int i = 0; i < recorderLines.size(); i++) {
            drawCenteredText(ctx.stream, ctx.bold, 9f, SLATE_900, rightCenterX, nameY - i * 12f, recorderLines.get(i));
        }
    }

    private void drawVoidWatermark(PDPageContentStream stream, PDType0Font bold) throws IOException {
        stream.saveGraphicsState();
        var gs = new PDExtendedGraphicsState();
        gs.setNonStrokingAlphaConstant(0.08f);
        stream.setGraphicsStateParameters(gs);
        stream.beginText();
        stream.setFont(bold, 68f);
        stream.setNonStrokingColor(CRIMSON);
        String text = "ĐÃ HỦY";
        float w = textWidth(bold, 68f, text);
        double angle = Math.toRadians(32);
        float cx = PAGE_W / 2f;
        float cy = PAGE_H / 2f;
        float tx = cx - (float) (Math.cos(angle) * (w / 2f));
        float ty = cy - (float) (Math.sin(angle) * (w / 2f));
        stream.setTextMatrix(Matrix.getRotateInstance(angle, tx, ty));
        stream.showText(text);
        stream.endText();
        stream.restoreGraphicsState();
    }

    private Path resolveRegularFontPath() {
        return List.of(
                configuredFont,
                "C:/Windows/Fonts/arial.ttf",
                "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
                "/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf"
        ).stream()
                .filter(p -> p != null && !p.isBlank() && Files.isRegularFile(Path.of(p)))
                .map(Path::of)
                .findFirst()
                .orElseThrow(() -> new ApiException(503, "DEPENDENCY_UNAVAILABLE", "Cấu hình APP_PDF_FONT với font Unicode để xuất biên lai."));
    }

    private List<Path> resolveBoldFontCandidates(Path regular) {
        List<Path> candidates = new ArrayList<>();
        String name = regular.getFileName().toString().toLowerCase(Locale.ROOT);
        Path dir = regular.getParent();
        if (dir != null) {
            if (name.equals("arial.ttf")) candidates.add(dir.resolve("arialbd.ttf"));
            if (name.equals("dejavusans.ttf")) candidates.add(dir.resolve("DejaVuSans-Bold.ttf"));
            if (name.equals("liberationsans-regular.ttf")) candidates.add(dir.resolve("LiberationSans-Bold.ttf"));
            if (name.equals("tahoma.ttf")) candidates.add(dir.resolve("tahomabd.ttf"));
            if (name.equals("segoeui.ttf")) candidates.add(dir.resolve("segoeuib.ttf"));
        }
        candidates.add(Path.of("C:/Windows/Fonts/arialbd.ttf"));
        candidates.add(Path.of("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"));
        candidates.add(Path.of("/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf"));
        return candidates;
    }

    private List<Path> resolveItalicFontCandidates(Path regular) {
        List<Path> candidates = new ArrayList<>();
        String name = regular.getFileName().toString().toLowerCase(Locale.ROOT);
        Path dir = regular.getParent();
        if (dir != null) {
            if (name.equals("arial.ttf")) candidates.add(dir.resolve("ariali.ttf"));
            if (name.equals("dejavusans.ttf")) candidates.add(dir.resolve("DejaVuSans-Oblique.ttf"));
            if (name.equals("liberationsans-regular.ttf")) candidates.add(dir.resolve("LiberationSans-Italic.ttf"));
            if (name.equals("segoeui.ttf")) candidates.add(dir.resolve("segoeuii.ttf"));
        }
        candidates.add(Path.of("C:/Windows/Fonts/ariali.ttf"));
        candidates.add(Path.of("/usr/share/fonts/truetype/dejavu/DejaVuSans-Oblique.ttf"));
        candidates.add(Path.of("/usr/share/fonts/truetype/liberation2/LiberationSans-Italic.ttf"));
        return candidates;
    }

    private static PDType0Font loadFont(PDDocument doc, Path path) throws IOException {
        try (var input = Files.newInputStream(path)) {
            return PDType0Font.load(doc, input, true);
        }
    }

    private static PDType0Font loadOptionalFont(PDDocument doc, List<Path> candidates, PDType0Font fallback) {
        for (Path path : candidates) {
            if (path != null && Files.isRegularFile(path)) {
                try {
                    return loadFont(doc, path);
                } catch (IOException | IllegalArgumentException ignored) {
                    // Fall back safely if companion font fails to load.
                }
            }
        }
        return fallback;
    }

    private static List<String> wrapText(PDType0Font font, float fontSize, String rawText, float maxWidth) throws IOException {
        String sanitized = Objects.toString(rawText, "").replaceAll("[\\p{Cntrl}]", " ").trim();
        if (sanitized.isEmpty()) return List.of("");

        List<String> lines = new ArrayList<>();
        StringBuilder current = new StringBuilder();
        for (String word : sanitized.split("\\s+")) {
            if (word.isEmpty()) continue;
            if (textWidth(font, fontSize, word) > maxWidth) {
                if (!current.isEmpty()) {
                    lines.add(current.toString());
                    current.setLength(0);
                }
                for (int i = 0; i < word.length(); i++) {
                    char ch = word.charAt(i);
                    String candidate = current.toString() + ch;
                    if (!current.isEmpty() && textWidth(font, fontSize, candidate) > maxWidth) {
                        lines.add(current.toString());
                        current.setLength(0);
                    }
                    current.append(ch);
                }
            } else {
                String candidate = current.isEmpty() ? word : current + " " + word;
                if (!current.isEmpty() && textWidth(font, fontSize, candidate) > maxWidth) {
                    lines.add(current.toString());
                    current.setLength(0);
                    current.append(word);
                } else {
                    if (!current.isEmpty()) current.append(' ');
                    current.append(word);
                }
            }
        }
        if (!current.isEmpty()) {
            lines.add(current.toString());
        }
        return lines.isEmpty() ? List.of("") : lines;
    }

    private static float textWidth(PDType0Font font, float fontSize, String text) throws IOException {
        return font.getStringWidth(text) / 1000f * fontSize;
    }

    private static void drawText(PDPageContentStream stream, PDType0Font font, float size, Color color, float x, float y, String text) throws IOException {
        stream.beginText();
        stream.setFont(font, size);
        stream.setNonStrokingColor(color);
        stream.newLineAtOffset(x, y);
        stream.showText(text);
        stream.endText();
    }

    private static void drawCenteredText(PDPageContentStream stream, PDType0Font font, float size, Color color, float centerX, float y, String text) throws IOException {
        float w = textWidth(font, size, text);
        drawText(stream, font, size, color, centerX - w / 2f, y, text);
    }

    private static void drawRightText(PDPageContentStream stream, PDType0Font font, float size, Color color, float rightX, float y, String text) throws IOException {
        float w = textWidth(font, size, text);
        drawText(stream, font, size, color, rightX - w, y, text);
    }

    private static void fillRect(PDPageContentStream stream, float x, float yBottom, float w, float h, Color fill) throws IOException {
        stream.setNonStrokingColor(fill);
        stream.addRect(x, yBottom, w, h);
        stream.fill();
    }

    private static void strokeRect(PDPageContentStream stream, float x, float yBottom, float w, float h, Color stroke, float width) throws IOException {
        stream.setStrokingColor(stroke);
        stream.setLineWidth(width);
        stream.addRect(x, yBottom, w, h);
        stream.stroke();
    }

    private static void drawLine(PDPageContentStream stream, float x1, float y1, float x2, float y2, Color stroke, float width) throws IOException {
        stream.setStrokingColor(stroke);
        stream.setLineWidth(width);
        stream.moveTo(x1, y1);
        stream.lineTo(x2, y2);
        stream.stroke();
    }

    static String formatVnd(Object rawAmount) {
        if (rawAmount == null) return "0 VND";
        BigDecimal value;
        try {
            value = decimal(rawAmount);
        } catch (RuntimeException e) {
            return Objects.toString(rawAmount, "0") + " VND";
        }
        var symbols = new DecimalFormatSymbols(Locale.US);
        symbols.setGroupingSeparator('.');
        symbols.setDecimalSeparator(',');
        boolean hasFraction = value.remainder(BigDecimal.ONE).compareTo(BigDecimal.ZERO) != 0;
        var df = new DecimalFormat(hasFraction ? "#,##0.00" : "#,##0", symbols);
        df.setGroupingUsed(true);
        return df.format(value) + " VND";
    }

    static String numberToVietnameseWords(Object rawAmount) {
        if (rawAmount == null) return "Không đồng";
        BigInteger dong;
        try {
            dong = decimal(rawAmount).setScale(0, RoundingMode.DOWN).toBigInteger();
        } catch (RuntimeException e) {
            return "Không đồng";
        }
        if (dong.signum() <= 0) return "Không đồng";

        List<Integer> parts = new ArrayList<>();
        BigInteger thousand = BigInteger.valueOf(1000);
        BigInteger remaining = dong;
        while (remaining.signum() > 0) {
            BigInteger[] divRem = remaining.divideAndRemainder(thousand);
            parts.add(divRem[1].intValue());
            remaining = divRem[0];
        }

        StringBuilder words = new StringBuilder();
        for (int i = parts.size() - 1; i >= 0; i--) {
            int val = parts.get(i);
            if (val > 0) {
                boolean hasHigher = i < parts.size() - 1;
                String partWords = readThreeDigits(val, hasHigher);
                String unit = i < UNITS.length && !UNITS[i].isEmpty() ? " " + UNITS[i] : "";
                words.append(partWords).append(unit).append(' ');
            }
        }
        String result = words.toString().trim();
        if (result.isEmpty()) return "Không đồng";
        return Character.toUpperCase(result.charAt(0)) + result.substring(1) + " đồng chẵn";
    }

    private static String readThreeDigits(int n, boolean hasHigher) {
        int hundreds = n / 100;
        int tens = (n % 100) / 10;
        int ones = n % 10;
        StringBuilder sb = new StringBuilder();
        if (hundreds > 0 || hasHigher) {
            sb.append(DIGITS[hundreds]).append(" trăm ");
        }
        if (tens > 1) {
            sb.append(DIGITS[tens]).append(" mươi ");
            if (ones == 1) sb.append("mốt ");
            else if (ones == 4) sb.append("tư ");
            else if (ones == 5) sb.append("lăm ");
            else if (ones > 0) sb.append(DIGITS[ones]).append(' ');
        } else if (tens == 1) {
            sb.append("mười ");
            if (ones == 5) sb.append("lăm ");
            else if (ones > 0) sb.append(DIGITS[ones]).append(' ');
        } else if (ones > 0) {
            if (hundreds > 0 || hasHigher) sb.append("lẻ ");
            sb.append(DIGITS[ones]).append(' ');
        }
        return sb.toString().trim();
    }

    static String formatDateTimeVn(Object rawIso) {
        if (rawIso == null) return "—";
        String raw = rawIso.toString().trim();
        if (raw.isEmpty()) return "—";
        ZonedDateTime zdt = parseZonedDateTime(raw);
        return zdt == null ? raw : VN_DATE_TIME.format(zdt);
    }

    static String formatSignatureDate(Object rawIso) {
        ZonedDateTime zdt = rawIso == null ? null : parseZonedDateTime(rawIso.toString().trim());
        LocalDate d = zdt != null ? zdt.toLocalDate() : LocalDate.now(VN_ZONE);
        return String.format("Ngày %02d tháng %02d năm %04d", d.getDayOfMonth(), d.getMonthValue(), d.getYear());
    }

    private static ZonedDateTime parseZonedDateTime(String raw) {
        try {
            return Instant.parse(raw).atZone(VN_ZONE);
        } catch (DateTimeParseException ignored) {
        }
        try {
            return OffsetDateTime.parse(raw).atZoneSameInstant(VN_ZONE);
        } catch (DateTimeParseException ignored) {
        }
        return null;
    }

    static String channelLabel(Object rawChannel) {
        String code = Objects.toString(rawChannel, "").trim();
        return switch (code) {
            case "CASH" -> "Tiền mặt";
            case "BANK_TRANSFER" -> "Chuyển khoản ngân hàng";
            case "QR" -> "Chuyển khoản VietQR";
            case "EWALLET" -> "Ví điện tử";
            default -> code.isEmpty() ? "—" : code;
        };
    }

    private static String str(Object value, String fallback) {
        String s = Objects.toString(value, "").replaceAll("[\\p{Cntrl}]", " ").trim();
        return s.isEmpty() ? fallback : s;
    }

    private static Object firstNonNull(Object... values) {
        for (Object v : values) {
            if (v != null && !v.toString().isBlank()) return v;
        }
        return null;
    }

    private static List<String> extractStringList(Object raw) {
        if (!(raw instanceof List<?> items)) return List.of();
        List<String> out = new ArrayList<>();
        for (Object item : items) {
            String s = Objects.toString(item, "").trim();
            if (!s.isEmpty()) out.add(s);
        }
        return out;
    }

    private static final class PdfCursor {
        final PDDocument doc;
        final PDType0Font regular;
        final PDType0Font bold;
        final PDType0Font italic;
        final boolean voided;
        final String receiptNo;
        PDPageContentStream stream;
        float y;

        PdfCursor(PDDocument doc, PDType0Font regular, PDType0Font bold, PDType0Font italic, boolean voided, String receiptNo) {
            this.doc = doc;
            this.regular = regular;
            this.bold = bold;
            this.italic = italic;
            this.voided = voided;
            this.receiptNo = receiptNo;
        }

        void newPage(boolean continuationHeader) throws IOException {
            closeCurrentStream();
            var page = new PDPage(PDRectangle.A4);
            doc.addPage(page);
            stream = new PDPageContentStream(doc, page);
            if (continuationHeader) {
                Color accent = voided ? CRIMSON : NAVY;
                fillRect(stream, 0, PAGE_H - 6f, PAGE_W, 6f, accent);
                y = PAGE_H - 30f;
                drawText(stream, bold, 10f, accent, MARGIN_X, y,
                        voided ? "BIÊN LAI THU TIỀN — HỦY (tiếp theo)" : "BIÊN LAI THU TIỀN (tiếp theo)");
                drawRightText(stream, regular, 8.8f, SLATE_500, MARGIN_X + CONTENT_W, y,
                        "Số biên lai: " + receiptNo);
                y -= 10f;
                drawLine(stream, MARGIN_X, y, MARGIN_X + CONTENT_W, y, SLATE_200, 0.8f);
                y -= 18f;
            } else {
                y = PAGE_H - 30f;
            }
        }

        void ensureSpace(float needed) throws IOException {
            if (y - needed < MIN_BODY_Y) {
                newPage(true);
            }
        }

        void closeCurrentStream() throws IOException {
            if (stream != null) {
                stream.close();
                stream = null;
            }
        }
    }
}
