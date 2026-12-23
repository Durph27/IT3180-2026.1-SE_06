package com.bluemoon.backend;

import com.bluemoon.backend.api.Contract;
import com.bluemoon.backend.repository.DomainStore;
import com.bluemoon.backend.security.Bootstrap;
import java.net.URI;
import java.net.http.*;
import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import static org.assertj.core.api.Assertions.*;
import static com.bluemoon.backend.api.Values.*;

/** Runs against the grants the application seeds itself, without any test-only widening. */
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties={
    "spring.datasource.url=jdbc:h2:mem:role_separation;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa","spring.datasource.password=",
    "app.bootstrap.password=Role-separation-password!",
    "logging.level.root=WARN"
})
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class RoleSeparationTests {
    @LocalServerPort int port;
    @Autowired Contract contract;
    @Autowired DomainStore db;
    @Autowired Bootstrap bootstrap;
    private final HttpClient client=HttpClient.newHttpClient();
    private final Map<String,String> roleIds=new HashMap<>();
    private String admin,manager,accountant,authority,household,resident;
    record Reply(int status,Map<String,Object> body){}

    @BeforeAll void setUp() throws Exception {
        admin=login("admin","Role-separation-password!");
        for(var role:objects(call("GET","/roles?size=100",null,admin).body().get("content")))roleIds.put(text(role,"code"),text(role,"id"));
        manager=token("MANAGER");accountant=token("ACCOUNTANT");authority=token("AUTHORITY");
        var building=created(call("POST","/buildings",map("code",unique(),"name","BlueMoon","address","Hà Nội"),manager));
        var apartment=created(call("POST","/apartments",map("buildingId",building,"code",unique(),"floorNo",3,"areaM2","70.00"),manager));
        household=created(call("POST","/households",map("code",unique()),manager));
        created(call("POST","/occupancies",map("householdId",household,"apartmentId",apartment,"validFrom",today().minusMonths(1).toString()),manager));
        resident=created(call("POST","/residents",map("fullName","Trần Thị "+unique(),"birthDate","1985-05-05","gender","FEMALE","identityNo",unique()),manager));
        created(call("POST","/households/"+household+"/members",map("residentId",resident,"relationship","HEAD","isHead",true,"validFrom",today().minusMonths(1).toString()),manager));
    }

    @Test void systemAdministratorManagesAccountsButSeesNoResidenceOrFees() throws Exception {
        assertThat(call("GET","/users",null,admin).status()).isEqualTo(200);
        assertThat(call("GET","/roles",null,admin).status()).isEqualTo(200);
        for(String path:List.of("/households","/residents","/residents/"+resident,"/residence-changes","/apartments",
                "/fee-types","/billing-periods","/invoices","/payments","/maintenance-funds"))
            assertThat(call("GET",path,null,admin).status()).as(path).isEqualTo(403);
        assertThat(call("POST","/fee-types",map("code",unique(),"name","Phí","basis","PER_M2","mandatory",true,"active",true),admin).status()).isEqualTo(403);
    }

    @Test
    void onlyAdminCanReadAuditHistory() throws Exception {
        var page = call("GET", "/audit-logs", null, admin);
        assertThat(page.status()).isEqualTo(200);
        String detail = "/audit-logs/" + text(objects(page.body().get("content")).getFirst(), "id");
        assertThat(call("GET", detail, null, admin).status()).isEqualTo(200);
        String residentToken = token("RESIDENT");
        String residentId = text(object(call("GET", "/auth/me", null, residentToken).body().get("user")), "id");
        try {
            for (String path : List.of("/audit-logs", detail)) {
                assertThat(call("GET", path, null, null).status()).isEqualTo(401);
                assertThat(call("GET", path, null, "invalid").status()).isEqualTo(401);
                for (String denied : List.of(manager, accountant, authority, residentToken)) {
                    var response = call("GET", path, null, denied);
                    assertThat(response.status()).isEqualTo(403);
                    assertThat(response.body()).containsEntry("code", "PERMISSION_DENIED");
                }
            }
        } finally {
            db.update("AppUser", residentId, map("status", "LOCKED"));
        }
    }

    @Test void accountantSeesHouseholdFeesButNoDemographics() throws Exception {
        assertThat(call("GET","/households/"+household,null,accountant).status()).isEqualTo(200);
        assertThat(call("GET","/occupancies",null,accountant).status()).isEqualTo(200);
        assertThat(call("GET","/invoices",null,accountant).status()).isEqualTo(200);
        assertThat(call("GET","/payments",null,accountant).status()).isEqualTo(200);
        assertThat(call("POST","/fee-types",map("code",unique(),"name","Phí dịch vụ","basis","PER_M2","mandatory",true,"active",true),accountant).status()).isEqualTo(201);
        for(String path:List.of("/residents","/residents/"+resident,"/households/"+household+"/members","/residence-changes"))
            assertThat(call("GET",path,null,accountant).status()).as(path).isEqualTo(403);
        assertThat(call("GET","/users",null,accountant).status()).isEqualTo(403);
    }

    @Test void managerRunsResidenceAndAccountsAndOnlyViewsFeeCollection() throws Exception {
        assertThat(call("GET","/households/"+household+"/members",null,manager).status()).isEqualTo(200);
        assertThat(call("GET","/residents/"+resident,null,manager).body().get("identityNo")).isNotNull();
        assertThat(call("GET","/users",null,manager).status()).isEqualTo(200);
        for(String path:List.of("/fee-types","/billing-periods","/invoices","/payments","/maintenance-funds"))
            assertThat(call("GET",path,null,manager).status()).as(path).isEqualTo(200);
        var period=map("code",unique(),"startDate",today().minusMonths(1).toString(),"endDate",today().toString(),
            "snapshotDate",today().toString(),"dueDate",today().plusDays(7).toString());
        assertThat(call("POST","/billing-periods",period,manager).status()).isEqualTo(403);
        assertThat(call("POST","/billing-periods",period,accountant).status()).isEqualTo(201);
        assertThat(call("POST","/fee-types",map("code",unique(),"name","Phí","basis","PER_M2","mandatory",true,"active",true),manager).status()).isEqualTo(403);
        assertThat(call("GET","/roles",null,manager).status()).isEqualTo(403);
    }

    @Test void authorityOnlyReadsResidence() throws Exception {
        assertThat(call("GET","/residents/"+resident,null,authority).status()).isEqualTo(200);
        assertThat(call("GET","/households/"+household+"/members",null,authority).status()).isEqualTo(200);
        for(String path:List.of("/invoices","/fee-types","/users"))
            assertThat(call("GET",path,null,authority).status()).as(path).isEqualTo(403);
        assertThat(call("POST","/households",map("code",unique()),authority).status()).isEqualTo(403);
    }

    @Test void rolePermissionsCanOnlyNarrowWithinTheRoleCeiling() throws Exception {
        String accountantRole=roleIds.get("ACCOUNTANT");
        var original=objects(call("GET","/roles/"+accountantRole+"/permissions",null,admin).body().get("items")).stream().map(p->text(p,"id")).toList();
        try {
            assertThat(call("PUT","/roles/"+accountantRole+"/permissions",map("permissionIds",List.of(permission("resident.read"))),admin).status()).isEqualTo(409);
            assertThat(call("PUT","/roles/"+accountantRole+"/permissions",map("permissionIds",List.of(permission("fee-type.read"))),admin).status()).isEqualTo(200);
            assertThat(call("PUT","/roles/"+roleIds.get("MANAGER")+"/permissions",map("permissionIds",List.of(permission("payment.record"))),admin).status()).isEqualTo(409);
            assertThat(call("PUT","/roles/"+roleIds.get("ADMIN")+"/permissions",map("permissionIds",List.of(permission("user.read"))),admin).status()).isEqualTo(409);
        } finally {
            assertThat(call("PUT","/roles/"+accountantRole+"/permissions",map("permissionIds",original),admin).status()).isEqualTo(200);
        }
    }

    @Test void startupWithdrawsGrantsLeftByTheOlderBroaderPolicy() throws Exception {
        db.jdbc().update("INSERT INTO role_permission VALUES (?,?)",UUID.fromString(roleIds.get("ACCOUNTANT")),UUID.fromString(permission("resident.read")));
        db.jdbc().update("INSERT INTO role_permission VALUES (?,?)",UUID.fromString(roleIds.get("ADMIN")),UUID.fromString(permission("invoice.read")));
        bootstrap.run(null);
        assertThat(granted("ACCOUNTANT")).doesNotContain("resident.read").contains("invoice.read","household.read");
        assertThat(granted("ADMIN")).doesNotContain("invoice.read").contains("user.read","rbac.manage");
    }

    @Test void noticesAreManagerOnlyAndDeliveredOncePerActiveResidentAccount() throws Exception {
        String inbox = "/me/notice-recipients", summary = inbox + "/summary";
        var payload = map("title", "Lịch cắt điện", "body", "Từ 8h đến 10h", "noticeType", "POWER");
        String key = unique();
        assertThat(call("POST", "/notices", payload, manager, key).status()).isEqualTo(422);
        String first = token("RESIDENT"), second = token("RESIDENT"), locked = token("RESIDENT");
        var lockedId = text(object(call("GET", "/auth/me", null, locked).body().get("user")), "id");
        db.update("AppUser", lockedId, map("status", "LOCKED"));
        for (String other : List.of(admin, accountant, authority, first)) {
            assertThat(call("POST", "/notices", payload, other, key).status()).isEqualTo(403);
            assertThat(call("GET", "/notices", null, other).status()).isEqualTo(403);
        }
        assertThat(call("GET", inbox, null, manager).status()).isEqualTo(403);
        assertThat(call("POST", "/notices", payload, manager).status()).isEqualTo(400);
        assertThat(call("POST", "/notices", map("title","  ","noticeType","GENERAL","body","X"), manager, key).status()).isEqualTo(400);
        assertThat(call("GET", summary, null, first).body()).containsEntry("unread", 0);

        var waiting = HttpRequest.newBuilder(URI.create("http://localhost:"+port+"/api"+summary+"?total=0&unread=0"))
                .header("Authorization", "Bearer "+first).GET().build();
        var change = client.sendAsync(waiting, HttpResponse.BodyHandlers.ofString());
        var sent = call("POST", "/notices", payload, manager, key);
        String notice = created(sent);
        assertThat(sent.body()).containsEntry("recipientCount", 2).containsEntry("readCount", 0);
        // A concurrent subscription either sees the new counts directly or receives a wakeup.
        assertThat(change.get(5, java.util.concurrent.TimeUnit.SECONDS).statusCode()).isIn(200, 204);
        assertThat(created(call("POST", "/notices", payload, manager, key))).isEqualTo(notice);
        assertThat(call("GET", "/notices?q=l%E1%BB%8Bch", null, manager).body()).containsEntry("totalElements", 1);
        assertThat(call("GET", "/notices/"+notice, null, admin).status()).isEqualTo(403);
        assertThat(call("GET", "/notices/"+notice, null, first).status()).isEqualTo(403);
        db.update("AppUser", lockedId, map("status", "ACTIVE"));
        assertThat(call("GET", inbox, null, locked).body()).containsEntry("totalElements", 0);
        var delivery = objects(call("GET", inbox+"?unread=true", null, first).body().get("content")).getFirst();
        assertThat(delivery).containsEntry("noticeId", notice).containsEntry("readAt", null).containsEntry("body", payload.get("body"));
        String read = "/notice-recipients/"+delivery.get("id")+"/read";
        assertThat(call("POST", read, null, second).status()).isEqualTo(404);
        var readAt = call("POST", read, null, first).body().get("readAt");
        assertThat(readAt).isNotNull();
        assertThat(call("POST", read, null, first).body()).containsEntry("readAt", readAt);
        assertThat(call("GET", inbox+"?unread=true", null, first).body()).containsEntry("totalElements", 0);
        assertThat(call("GET", summary, null, second).body()).containsEntry("unread", 1);
        assertThat(call("GET", "/notices/"+notice, null, manager).body()).containsEntry("readCount", 1);
        assertThat(call("POST", inbox+"/read-all", null, second).body()).containsEntry("unread", 0);
        assertThat(call("GET", "/notices/"+notice, null, manager).body()).containsEntry("readCount", 2);

        String path = "/notices/"+notice, editKey = unique();
        var edit = map("title", "Đổi lịch", "body", "Từ 9h đến 11h", "noticeType", "URGENT", "version", 1);
        for (String other : List.of(admin, accountant, authority, first))
            assertThat(call("PUT", path, edit, other, editKey).status()).isEqualTo(403);
        var updated = call("PUT", path, edit, manager, editKey);
        assertThat(updated.status()).as(updated.body().toString()).isEqualTo(200);
        assertThat(updated.body()).containsEntry("id", notice).containsEntry("readCount", 0).containsEntry("recipientCount", 2)
                .containsEntry("version", 2).containsEntry("createdAt", sent.body().get("createdAt"));
        assertThat(updated.body().get("updatedAt")).isNotNull();
        assertThat(call("GET", "/notices", null, manager).body()).containsEntry("totalElements", 1);
        assertThat(call("GET", inbox, null, locked).body()).containsEntry("totalElements", 0);
        assertThat(call("POST", read+"?version=1", null, first).status()).isEqualTo(409);
        assertThat(call("POST", inbox+"/read-all?revision=1", null, first).status()).isEqualTo(409);
        var revised = objects(call("GET", inbox+"?unread=true", null, first).body().get("content")).getFirst();
        assertThat(revised).containsEntry("id", delivery.get("id")).containsEntry("noticeId", notice)
                .containsEntry("body", edit.get("body")).containsEntry("readAt", null).containsEntry("version", 2);
        assertThat(call("POST", read+"?version=2", null, first).status()).isEqualTo(200);
        assertThat(call("PUT", path, edit, manager, editKey).status()).isEqualTo(200);
        assertThat(call("PUT", path, edit, manager, unique()).status()).isEqualTo(409);
        edit.put("version", 2);
        assertThat(call("PUT", path, edit, manager, unique()).body()).containsEntry("readCount", 1).containsEntry("version", 2);
        edit.put("body", "Từ 10h đến 11h");
        assertThat(call("PUT", path, edit, manager, unique()).status()).isEqualTo(200);
        // The second recipient had not read version 2. Their counts are unchanged.
        assertThat(call("GET", summary+"?total=1&unread=1&revision=2", null, second).body())
                .containsEntry("total", 1).containsEntry("unread", 1).containsEntry("revision", 3);
    }

    private List<String> granted(String role) {
        return db.jdbc().queryForList("SELECT p.code FROM role_permission rp JOIN app_permission p ON p.id=rp.permission_id JOIN app_role r ON r.id=rp.role_id WHERE r.code=?",String.class,role);
    }
    private String permission(String code) { return text(db.where("Permission","code",code).getFirst(),"id"); }
    private String unique() { return UUID.randomUUID().toString().substring(0,8); }
    private String created(Reply reply) {
        assertThat(reply.status()).as(reply.body().toString()).isEqualTo(201);
        return text(reply.body(),"id");
    }
    private String token(String role) throws Exception {
        String username="u"+unique();
        String id=created(call("POST","/users",map("username",username,"displayName","Test "+role,"password","User-test-password!"),admin));
        assertThat(call("PUT","/users/"+id+"/roles",map("roleIds",List.of(roleIds.get(role))),admin).status()).isEqualTo(200);
        return login(username,"User-test-password!");
    }
    private String login(String username,String password) throws Exception {
        var reply=call("POST","/auth/login",map("username",username,"password",password),null);
        assertThat(reply.status()).as(reply.body().toString()).isEqualTo(200);
        return text(reply.body(),"accessToken");
    }
    private Reply call(String method,String path,Object body,String token) throws Exception {
        return call(method,path,body,token,null);
    }
    private Reply call(String method,String path,Object body,String token,String key) throws Exception {
        var request=HttpRequest.newBuilder(URI.create("http://localhost:"+port+"/api"+path)).header("Content-Type","application/json");
        if(key!=null)request.header("Idempotency-Key",key);
        if(token!=null)request.header("Authorization","Bearer "+token);
        request.method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(contract.json.writeValueAsString(body)));
        var response=client.send(request.build(),HttpResponse.BodyHandlers.ofByteArray());
        Object parsed=response.body().length==0?Map.of():contract.json.readValue(response.body(),Object.class);
        return new Reply(response.statusCode(),parsed instanceof List<?>?map("items",parsed):object(parsed));
    }
}
