package com.bluemoon.backend.repository;

import com.bluemoon.backend.api.ApiException;
import com.bluemoon.backend.security.Actor;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;
import java.util.*;

import static com.bluemoon.backend.api.Values.*;

/**
 * Database-side filtering, sorting and pagination for the residence lists used by
 * several screens. Apartment status is derived from active occupancy in one SQL
 * statement, not one database round trip per apartment per page.
 */
@Repository
public class ResidenceListRepository {
    private static final Set<String> MODELS = Set.of("Apartment", "Household", "HouseholdApartment", "Building");
    private final DomainStore db;

    public ResidenceListRepository(DomainStore db) {
        this.db = db;
    }

    public static boolean supports(String model) {
        return model != null && MODELS.contains(model);
    }

    public Map<String, Object> list(String model, Map<String, String> query, Actor actor) {
        if (!supports(model)) throw new IllegalArgumentException("Unsupported residence model");
        String[] sort = query.getOrDefault("sort", "id,asc").split(",", -1);
        if (sort.length != 2 || !Set.of("asc", "desc").contains(sort[1]) || !db.fields(model).containsKey(sort[0]))
            throw ApiException.bad("Sort không được hỗ trợ.");
        String sortColumn = db.column(model, sort[0]);
        boolean ascending = "asc".equals(sort[1]);
        String direction = ascending ? " ASC" : " DESC";
        String nulls = ascending ? " NULLS FIRST" : " NULLS LAST";
        int page = Integer.parseInt(query.getOrDefault("page", "0"));
        int size = Integer.parseInt(query.getOrDefault("size", "20"));
        long offset = (long) page * size;

        var args = new ArrayList<Object>();
        var filters = new ArrayList<String>();
        LocalDate today = today();
        String source = "SELECT r.* FROM " + db.table(model) + " r";
        if (model.equals("Apartment")) {
            source = """
                SELECT r.id, r.building_id, r.code, r.floor_no, r.area_m2,
                    CASE WHEN r.status = 'INACTIVE' THEN 'INACTIVE'
                         WHEN EXISTS (SELECT 1 FROM household_apartment o
                           WHERE o.apartment_id = r.id AND o.valid_from <= ?
                             AND (o.valid_to IS NULL OR o.valid_to > ?)) THEN 'OCCUPIED'
                         ELSE 'VACANT' END AS status
                FROM apartment r
                """;
            args.add(today);
            args.add(today);
        }

        // Same scope as ResourceViews.visible: active occupancy for apartments/buildings,
        // and every occupancy record of permitted households (including history).
        if (actor.scoped()) {
            if (actor.households().isEmpty()) {
                filters.add("1 = 0");
            } else {
                var householdIds = actor.households().stream().map(UUID::fromString).toList();
                String placeholders = String.join(", ", Collections.nCopies(householdIds.size(), "?"));
                switch (model) {
                    case "Household" -> filters.add("v.id IN (" + placeholders + ")");
                    case "HouseholdApartment" -> filters.add("v.household_id IN (" + placeholders + ")");
                    case "Apartment", "Building" -> {
                        String relation = model.equals("Apartment")
                                ? "household_apartment o WHERE o.apartment_id = v.id"
                                : "household_apartment o JOIN apartment a ON a.id = o.apartment_id WHERE a.building_id = v.id";
                        filters.add("EXISTS (SELECT 1 FROM " + relation
                                + " AND o.valid_from <= ? AND (o.valid_to IS NULL OR o.valid_to > ?)"
                                + " AND o.household_id IN (" + placeholders + "))");
                        args.add(today);
                        args.add(today);
                    }
                    default -> throw new IllegalArgumentException("Unsupported residence model");
                }
                args.addAll(householdIds);
            }
        }

        // SprintApi has already validated query keys/types against the API contract.
        // Bind all filter values; interpolated column names come only from the mapping.
        for (var entry : query.entrySet()) {
            String field = entry.getKey(), value = entry.getValue();
            if (Set.of("page", "size", "sort").contains(field)) continue;
            if (field.equals("at") && model.equals("HouseholdApartment")) {
                filters.add("v.valid_from <= ? AND (v.valid_to IS NULL OR v.valid_to > ?)");
                args.add(LocalDate.parse(value));
                args.add(LocalDate.parse(value));
                continue;
            }
            filters.add("v." + db.column(model, field) + " = ?");
            args.add(field.endsWith("Id") || field.equals("id") ? UUID.fromString(value) : value);
        }
        String from = " FROM (" + source + ") v" + (filters.isEmpty() ? "" : " WHERE " + String.join(" AND ", filters));
        // Java previously sorted by binary string order, not the server's locale.
        // PostgreSQL's C collation keeps code/name/address/status ordering deterministic;
        // H2's default collation is already binary.
        if (Set.of("code", "name", "address", "status").contains(sort[0])
                && Boolean.TRUE.equals(db.jdbc().execute((ConnectionCallback<Boolean>) c ->
                        "PostgreSQL".equals(c.getMetaData().getDatabaseProductName())))) {
            sortColumn += " COLLATE \"C\"";
        }
        int total = Objects.requireNonNull(db.jdbc().queryForObject("SELECT COUNT(*)" + from, Integer.class, args.toArray()));
        List<Map<String, Object>> content = List.of();
        if (offset < total) {
            args.add(size);
            args.add(offset);
            content = db.jdbc().query("SELECT v.*" + from
                    + " ORDER BY v." + sortColumn + direction + nulls + ", v.id" + direction
                    + " LIMIT ? OFFSET ?", (rs, n) -> db.read(model, rs), args.toArray());
        }
        return map("content", content, "page", page, "size", size, "totalElements", total,
                "totalPages", (int) ((total + (long) size - 1) / size));
    }
}
