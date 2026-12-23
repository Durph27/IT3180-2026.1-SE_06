package com.bluemoon.backend.repository;

import com.bluemoon.backend.api.ApiException;
import com.bluemoon.backend.security.Actor;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.stereotype.Repository;

import java.util.*;

import static com.bluemoon.backend.api.Values.*;

/** Pages invoices and their amounts in the database and loads lines only for the requested page. */
@Repository
public class InvoiceListRepository {
    private final DomainStore db;
    public InvoiceListRepository(DomainStore db) { this.db = db; }

    public Map<String,Object> list(Map<String,String> query, Actor actor) {
        String[] sort = query.getOrDefault("sort", "id,asc").split(",", -1);
        if (sort.length != 2 || !Set.of("asc", "desc").contains(sort[1])) throw ApiException.bad("Sort không được hỗ trợ.");
        String sortColumn = switch (sort[0]) {
            case "totalAmount" -> "calculated_total";
            case "paidAmount" -> "calculated_paid";
            case "outstandingAmount" -> "calculated_outstanding";
            default -> {
                if (!db.fields("Invoice").containsKey(sort[0])) throw ApiException.bad("Sort không được hỗ trợ.");
                yield db.column("Invoice", sort[0]);
            }
        };
        // Same order and null handling as ResourceViews, including id tie-break.
        boolean asc = "asc".equals(sort[1]);
        String direction = asc ? " ASC" : " DESC";
        String nulls = asc ? " NULLS FIRST" : " NULLS LAST";
        if (Set.of("invoiceNo", "status").contains(sort[0])
                && Boolean.TRUE.equals(db.jdbc().execute((ConnectionCallback<Boolean>) c ->
                        "PostgreSQL".equals(c.getMetaData().getDatabaseProductName())))) sortColumn += " COLLATE \"C\"";
        int page = Integer.parseInt(query.getOrDefault("page", "0"));
        int size = Integer.parseInt(query.getOrDefault("size", "20"));
        long offset = (long) page * size;
        var args = new ArrayList<Object>();
        var filters = new ArrayList<String>();
        if (actor.scoped()) {
            if (actor.households().isEmpty()) filters.add("1=0");
            else {
                filters.add("o.household_id IN (" + marks(actor.households().size()) + ")");
                actor.households().stream().map(UUID::fromString).forEach(args::add);
            }
        }
        for (var entry : query.entrySet()) {
            String field = entry.getKey(), value = entry.getValue();
            if (Set.of("sort", "page", "size").contains(field)) continue;
            if (field.equals("householdId")) filters.add("o.household_id = ?");
            else filters.add("i." + db.column("Invoice", field) + " = ?");
            args.add(field.endsWith("Id") ? UUID.fromString(value) : value);
        }
        String from = " FROM invoice i JOIN household_apartment o ON o.id = i.occupancy_id"
                + (filters.isEmpty() ? "" : " WHERE " + String.join(" AND ", filters));
        int total = Objects.requireNonNull(db.jdbc().queryForObject("SELECT COUNT(*)" + from, Integer.class, args.toArray()));
        List<Map<String,Object>> content = List.of();
        if (offset < total) {
            args.add(size);
            args.add(offset);
            // Monetary totals are calculated once in SQL, counting only POSTED allocations.
            // Never select from a client-provided identifier or interpolate a filter value.
            String amounts = """
                SELECT i.*,
                    COALESCE((SELECT SUM(l.amount) FROM invoice_line l WHERE l.invoice_id = i.id), 0) AS calculated_total,
                    COALESCE((SELECT SUM(a.amount) FROM invoice_line l
                        JOIN payment_allocation a ON a.invoice_line_id = l.id
                        JOIN payment p ON p.id = a.payment_id AND p.status = 'POSTED'
                        WHERE l.invoice_id = i.id), 0) AS calculated_paid
                """;
            content = db.jdbc().query("SELECT v.*, (v.calculated_total-v.calculated_paid) AS calculated_outstanding FROM ("
                    + amounts + from + ") v ORDER BY " + sortColumn + direction + nulls + ", v.id" + direction
                    + " LIMIT ? OFFSET ?", (rs, n) -> {
                var row = db.read("Invoice", rs);
                row.put("totalAmount", money(rs.getBigDecimal("calculated_total")));
                row.put("paidAmount", money(rs.getBigDecimal("calculated_paid")));
                row.put("outstandingAmount", money(rs.getBigDecimal("calculated_outstanding")));
                return row;
            }, args.toArray());
            if (!content.isEmpty()) {
                var ids = content.stream().map(row -> UUID.fromString(text(row,"id"))).toArray();
                var lines = db.query("InvoiceLine", " WHERE invoice_id IN (" + marks(ids.length) + ")", ids);
                var grouped = new HashMap<String,List<Map<String,Object>>>();
                for (var line : lines) grouped.computeIfAbsent(text(line,"invoiceId"), ignored -> new ArrayList<>()).add(line);
                for (var row : content) row.put("lines", grouped.getOrDefault(text(row,"id"), List.of()));
            }
        }
        return map("content", content, "page", page, "size", size, "totalElements", total,
                "totalPages", (int) ((total + (long) size - 1) / size));
    }

    private static String marks(int n) { return String.join(", ", Collections.nCopies(n, "?")); }
}
