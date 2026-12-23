package com.bluemoon.backend;

import com.bluemoon.backend.api.*;
import com.bluemoon.backend.repository.DomainStore;
import java.net.URI;
import java.net.http.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.text.PDFTextStripper;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import static org.assertj.core.api.Assertions.*;
import static com.bluemoon.backend.api.Values.*;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties={
    "spring.datasource.url=jdbc:h2:mem:sprint1;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa","spring.datasource.password=",
    "app.bootstrap.password=Sprint1-test-password!",
    "logging.level.root=WARN"
})
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class SprintOneTests {
    @LocalServerPort int port;
    @Autowired Contract contract;
    @Autowired DomainStore db;
    private final HttpClient client=HttpClient.newHttpClient();
    String admin;
    private final Map<String,String> roleIds=new HashMap<>();
    record Reply(int status,Map<String,Object> body,HttpResponse<byte[]> response){}
    record Home(String household,String apartment,String occupancy){}
    record Bill(Home home,String period,String invoice,String line){}
    String unique(){return UUID.randomUUID().toString().substring(0,8);}
    String id(Map<String,Object> value){return text(value,"id");}
    String start(){return today().minusMonths(1).toString();}
    @BeforeAll void loginAdmin() throws Exception {
        // Business-flow tests drive every module from one operator account, so this test database
        // gives ADMIN the full catalog. Real role boundaries are covered by RoleSeparationTests.
        db.jdbc().update("INSERT INTO role_permission SELECT r.id,p.id FROM app_role r CROSS JOIN app_permission p WHERE r.code='ADMIN'"
            +" AND NOT EXISTS (SELECT 1 FROM role_permission rp WHERE rp.role_id=r.id AND rp.permission_id=p.id)");
        admin=login("admin","Sprint1-test-password!");
        var reply=call("GET","/roles?size=100",null,admin,null);assertThat(reply.status()).as(reply.body().toString()).isEqualTo(200);
        for(var role:objects(reply.body().get("content")))roleIds.put(text(role,"code"),id(role));
    }
    String login(String username,String password)throws Exception {
        var reply=call("POST","/auth/login",map("username",username,"password",password),null,null);
        assertThat(reply.status()).as(reply.body().toString()).isEqualTo(200);
        return text(reply.body(),"accessToken");
    }
    Reply call(String method,String path,Object body,String token,String command)throws Exception {
        var request=HttpRequest.newBuilder(URI.create("http://localhost:"+port+"/api"+path)).header("Content-Type","application/json");
        if(token!=null)request.header("Authorization","Bearer "+token);
        if(command!=null)request.header("Idempotency-Key",command);
        request.method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(contract.json.writeValueAsString(body)));
        return receive(client.send(request.build(),HttpResponse.BodyHandlers.ofByteArray()));
    }
    Reply receive(HttpResponse<byte[]> response) {
        Object parsed=response.body().length==0?Map.of():contract.json.readValue(response.body(),Object.class);
        Map<String,Object> body=parsed instanceof List<?>?map("items",parsed):object(parsed);
        return new Reply(response.statusCode(),body,response);
    }
    Map<String,Object> create(String path,Map<String,Object> body)throws Exception {
        var reply=call("POST",path,body,admin,null);assertThat(reply.status()).as(path+": "+reply.body()).isEqualTo(201);
        assertThat(reply.response().headers().firstValue("Location")).isPresent();return reply.body();
    }
    Home home()throws Exception {
        var building=create("/buildings",map("code",unique(),"name","BlueMoon","address","Hà Nội"));
        var apartment=create("/apartments",map("buildingId",id(building),"code",unique(),"floorNo",2,"areaM2","80.00"));
        var household=create("/households",map("code",unique()));
        var occupancy=create("/occupancies",map("householdId",id(household),"apartmentId",id(apartment),"validFrom",start()));
        return new Home(id(household),id(apartment),id(occupancy));
    }
    Map<String,Object> resident()throws Exception {return create("/residents",map("fullName","Nguyễn Văn "+unique(),"birthDate","1990-01-01","gender","MALE","identityNo",unique()));}
    Map<String,Object> member(Home home,Map<String,Object> resident,boolean head)throws Exception {
        return create("/households/"+home.household()+"/members",map("residentId",id(resident),"relationship",head?"HEAD":"CHILD","isHead",head,"validFrom",start()));
    }
    Map<String,Object> user(String role,String residentId)throws Exception {
        var user=create("/users",map("username","u"+unique(),"displayName","Test "+role,"password","User-test-password!","residentId",residentId));
        assertThat(call("PUT","/users/"+id(user)+"/roles",map("roleIds",List.of(roleIds.get(role))),admin,null).status()).isEqualTo(200);return user;
    }
    String token(Map<String,Object> user)throws Exception {return login(text(user,"username"),"User-test-password!");}
    @Test void managerCanManageAccountsButCannotModifyAdminOrAssignRoles() throws Exception {
        String manager = token(user("MANAGER", null));
        assertThat(call("GET", "/users", null, manager, null).status()).isEqualTo(200);
        var created = call("POST", "/users", map("username", "u"+unique(), "displayName", "Managed user",
                "password", "User-test-password!"), manager, null);
        assertThat(created.status()).isEqualTo(201);
        String target = id(created.body());
        assertThat(call("PATCH", "/users/"+target, map("displayName", "Updated user"), manager, null).status()).isEqualTo(200);
        assertThat(call("PUT", "/users/"+target+"/status", map("status", "LOCKED"), manager, null).status()).isEqualTo(200);
        assertThat(call("POST", "/users/"+target+"/reset-password", map("newPassword", "Updated-password!"), manager, null).status()).isEqualTo(204);
        assertThat(call("PUT", "/users/"+target+"/roles", map("roleIds", List.of(roleIds.get("ADMIN"))), manager, null).status()).isEqualTo(403);
        String adminId = id(db.where("AppUser", "username", "admin").getFirst());
        assertThat(call("PATCH", "/users/"+adminId, map("displayName", "Changed"), manager, null).status()).isEqualTo(403);
        assertThat(call("PUT", "/users/"+adminId+"/status", map("status", "LOCKED"), manager, null).status()).isEqualTo(403);
        assertThat(call("POST", "/users/"+adminId+"/reset-password", map("newPassword", "Updated-password!"), manager, null).status()).isEqualTo(403);
    }
    Map<String,Object> fee(boolean mandatory)throws Exception {return create("/fee-types",map("code",unique(),"name","Phí bảo trì","basis","PER_M2","mandatory",mandatory,"active",true));}
    Bill draft()throws Exception {
        Home home=home();var period=create("/billing-periods",map("code",unique(),"startDate",start(),"endDate",today().toString(),"snapshotDate",today().toString(),"dueDate",today().plusDays(7).toString()));
        var invoice=create("/invoices",map("occupancyId",home.occupancy(),"periodId",id(period)));var fee=fee(true);
        var line=line(id(invoice),0,map("feeTypeId",id(fee),"description","Bảo trì thang máy","quantity","80.000","unitPrice","10.00"),201).body();
        return new Bill(home,id(period),id(invoice),id(line));
    }
    Reply line(String invoice,long version,Map<String,Object>body,int expected)throws Exception {
        var request=HttpRequest.newBuilder(URI.create("http://localhost:"+port+"/api/invoices/"+invoice+"/lines"))
            .header("Content-Type","application/json").header("Authorization","Bearer "+admin).header("If-Match","\""+version+"\"")
            .POST(HttpRequest.BodyPublishers.ofString(contract.json.writeValueAsString(body))).build();
        var reply=receive(client.send(request,HttpResponse.BodyHandlers.ofByteArray()));assertThat(reply.status()).as(reply.body().toString()).isEqualTo(expected);return reply;
    }
    void issue(Bill bill)throws Exception {assertThat(call("POST","/billing-periods/"+bill.period()+"/issue",null,admin,unique()).status()).isEqualTo(200);}
    Map<String,Object> payment(Bill bill,String amount) {return map("householdId",bill.home().household(),"channel","CASH","amount",amount,"paidAt",Instant.now().minusSeconds(1).toString(),"allocations",List.of(map("invoiceLineId",bill.line(),"amount",amount)));}

    @Test void exactlyFiveRolesAndAuthorityCannotReadFinanceOrWriteResidence() throws Exception {
        assertThat(roleIds.keySet()).containsExactlyInAnyOrder("ADMIN","MANAGER","AUTHORITY","ACCOUNTANT","RESIDENT");
        assertThat(call("POST","/roles",map("code","STAFF","name","Staff"),admin,null).status()).isEqualTo(400);
        assertThat(call("POST","/roles",map("code","ADMIN","name","Duplicate"),admin,null).status()).isEqualTo(409);
        var person=resident(); String authority=token(user("AUTHORITY",null));
        assertThat(call("GET","/residents/"+id(person),null,authority,null).body().get("identityNo")).isEqualTo(person.get("identityNo"));
        assertThat(call("GET","/households",null,authority,null).status()).isEqualTo(200);
        assertThat(call("GET","/payments",null,authority,null).status()).isEqualTo(403);
        assertThat(call("GET","/roles",null,authority,null).status()).isEqualTo(403);
        assertThat(call("POST","/residents",map("fullName","Forbidden","birthDate","1990-01-01","gender","MALE","identityNo",null),authority,null).status()).isEqualTo(403);
        var paymentPermission=db.where("Permission","code","payment.record").getFirst();
        assertThat(call("PUT","/roles/"+roleIds.get("AUTHORITY")+"/permissions",map("permissionIds",List.of(id(paymentPermission))),admin,null).status()).isEqualTo(409);
    }
    @Test void everyApiStorageFieldExistsInMigratedDatabase() {
        for (String model : contract.section("entities").keySet()) {
            var entity=contract.entity(model);
            var fields=object(entity.get("fields"));
            String columns=String.join(",",fields.values().stream().map(v->text(object(v),"column")).toList());
            assertThatCode(()->db.jdbc().queryForList("SELECT "+columns+" FROM "+text(entity,"table")+" WHERE 1=0"))
                .as("API storage mapping for %s",model).doesNotThrowAnyException();
        }
    }

    @Test void schemasRejectUnknownFieldsInvalidTypesAndDuplicateApartments()throws Exception {
        var home=home();var apartment=call("GET","/apartments/"+home.apartment(),null,admin,null).body();
        assertThat(apartment.get("status")).isEqualTo("OCCUPIED");
        var body=map("buildingId",apartment.get("buildingId"),"code",apartment.get("code"),"floorNo",2,"areaM2","80.00");
        assertThat(call("POST","/apartments",body,admin,null).status()).isEqualTo(409);
        body.put("code",unique());body.put("areaM2","0.00");assertThat(call("POST","/apartments",body,admin,null).status()).isEqualTo(400);
        body.put("areaM2",80);assertThat(call("POST","/apartments",body,admin,null).status()).isEqualTo(400);
        body.put("areaM2","80.00");body.put("floorNo",Long.MAX_VALUE);assertThat(call("POST","/apartments",body,admin,null).status()).isEqualTo(400);
        body.put("floorNo",2);body.put("status","VACANT");assertThat(call("POST","/apartments",body,admin,null).status()).isEqualTo(400);
        assertThat(call("GET","/apartments?unknown=x",null,admin,null).status()).isEqualTo(400);
        assertThat(call("GET","/apartments?size=0",null,admin,null).status()).isEqualTo(400);
        assertThat(call("GET","/apartments?sort=passwordHash,asc",null,admin,null).status()).isEqualTo(400);
        assertThat(call("PATCH","/apartments/"+home.apartment(),Map.of(),admin,null).status()).isEqualTo(400);
        assertThat(call("POST","/occupancies",map("householdId",home.household(),"apartmentId",home.apartment(),"validFrom",today().toString()),admin,null).status()).isEqualTo(422);
        contract.validate(apartment,object(contract.section("schemas").get("Apartment")),"response");
    }
    @Test void permissionsApplyImmediatelyAndLastAdminCannotBeRemoved()throws Exception {
        var user=user("ACCOUNTANT",null);String token=token(user);
        assertThat(call("POST","/buildings",map("code",unique(),"name","x","address","x"),token,null).status()).isEqualTo(403);
        assertThat(call("PUT","/users/"+id(user)+"/roles",map("roleIds",List.of(roleIds.get("MANAGER"))),admin,null).status()).isEqualTo(200);
        assertThat(call("POST","/buildings",map("code",unique(),"name","x","address","x"),token,null).status()).isEqualTo(201);
        assertThat(call("PUT","/users/"+id(user)+"/status",map("status","LOCKED"),admin,null).status()).isEqualTo(200);
        assertThat(call("GET","/auth/me",null,token,null).status()).isEqualTo(401);
        String adminId=text(object(call("GET","/auth/me",null,admin,null).body().get("user")),"id");
        assertThat(call("PUT","/users/"+adminId+"/roles",map("roleIds",List.of()),admin,null).status()).isEqualTo(409);
        assertThat(call("GET","/roles",null,admin,null).status()).isEqualTo(200);
    }
    @Test void usernamesRejectDiacriticsButLoginStaysCompatible()throws Exception {
        String name="nguyễn"+unique();
        var body=map("username",name,"displayName","Test","password","User-test-password!");
        assertThat(call("POST","/users",body,admin,null).status()).isEqualTo(400);
        assertThat(db.where("AppUser","username",name)).isEmpty();
        assertThat(call("POST","/auth/login",map("username",name,"password","wrong"),null,null).status()).isEqualTo(401);
        body.put("username","nguyen.van-a_"+unique());
        assertThat(call("POST","/users",body,admin,null).status()).isEqualTo(201);
    }
    @Test void roleAssignmentsAllowResidentAndOnlyOneStaffRole() throws Exception {
        var target = user("MANAGER", null);
        String path = "/users/" + id(target) + "/roles";
        var staff = List.of("ADMIN", "MANAGER", "ACCOUNTANT", "AUTHORITY");
        assertThat(call("PUT", path, map("roleIds", List.of(roleIds.get("RESIDENT"))), admin, null).status()).isEqualTo(200);
        for (String role : staff) {
            assertThat(call("PUT", path, map("roleIds", List.of(roleIds.get("RESIDENT"), roleIds.get(role))), admin, null).status()).isEqualTo(200);
            assertThat(call("PUT", path, map("roleIds", List.of(roleIds.get(role))), admin, null).status()).isEqualTo(200);
        }
        for (int i = 0; i < staff.size(); i++) {
            for (int j = i + 1; j < staff.size(); j++) {
                var pair = List.of(roleIds.get(staff.get(i)), roleIds.get(staff.get(j)));
                assertThat(call("PUT", path, map("roleIds", pair), admin, null).status()).isEqualTo(400);
                assertThat(call("PUT", path, map("roleIds", List.of(roleIds.get("RESIDENT"), pair.get(0), pair.get(1))), admin, null).status()).isEqualTo(400);
            }
        }
        var retained = objects(call("GET", path, null, admin, null).body().get("items"));
        assertThat(retained).extracting(role -> text(role, "code")).containsExactly("AUTHORITY");
    }
    @Test void passwordChangeRevokesOldTokenAndDoesNotExposeSecrets()throws Exception {
        var user=user("MANAGER",null);String old=token(user);
        var reply=call("POST","/auth/change-password",map("currentPassword","User-test-password!","newPassword","Changed-password-123!"),old,null);
        assertThat(reply.status()).isEqualTo(204);assertThat(call("GET","/auth/me",null,old,null).status()).isEqualTo(401);
        String fresh=login(text(user,"username"),"Changed-password-123!");
        assertThat(call("GET","/auth/me",null,fresh,null).body().toString()).doesNotContain("passwordHash","Changed-password");
        assertThat(db.all("AuditLog").toString()).doesNotContain("Changed-password-123!","User-test-password!");
    }
    @Test void residentScopeFiltersBeforeCountingAndMasksOtherIdentity()throws Exception {
        Home mine=home(),other=home();var r=resident();member(mine,r,true);var relative=resident();member(mine,relative,false);
        String token=token(user("RESIDENT",id(r)));
        assertThat(call("GET","/households/"+other.household(),null,token,null).status()).isEqualTo(404);
        var list=call("GET","/apartments?size=100",null,token,null).body();assertThat(((Number)list.get("totalElements")).intValue()).isEqualTo(1);
        assertThat(call("GET","/residents/"+id(relative),null,token,null).body().get("identityNo")).isNull();
        assertThat(call("GET","/residents/"+id(r),null,token,null).body().get("identityNo")).isEqualTo(r.get("identityNo"));
        assertThat(call("POST","/payments",Map.of(),token,unique()).status()).isEqualTo(400);
        assertThat(call("GET","/payments?householdId="+other.household(),null,token,null).body().get("totalElements")).isEqualTo(0);
        assertThat(call("POST","/households",map("code",unique()),token,null).status()).isEqualTo(403);
    }
    @Test void residencePagesIncludeSeededApartmentsAndPreserveFiltersAndScope() throws Exception {
        String accountant = token(user("ACCOUNTANT", null));
        var first = call("GET", "/apartments?page=0&size=100&sort=code,asc", null, accountant, null);
        var second = call("GET", "/apartments?page=1&size=100&sort=code,asc", null, accountant, null);
        assertThat(first.status()).isEqualTo(200);
        assertThat(second.status()).isEqualTo(200);
        assertThat(((Number) first.body().get("totalElements")).intValue()).isGreaterThanOrEqualTo(1200);
        assertThat(first.body().get("totalElements")).isEqualTo(second.body().get("totalElements"));
        var rows = new ArrayList<>(objects(first.body().get("content")));
        rows.addAll(objects(second.body().get("content")));
        assertThat(rows).hasSize(200).extracting(row -> row.get("id")).doesNotHaveDuplicates();
        assertThat(rows).extracting(row -> text(row, "code")).isSorted();
        for (String endpoint : List.of("/households?sort=code,asc", "/occupancies?at=" + today())) {
            var pageOne = call("GET", endpoint + "&page=0&size=100", null, accountant, null);
            var pageTwo = call("GET", endpoint + "&page=1&size=100", null, accountant, null);
            assertThat(pageOne.status()).isEqualTo(200);
            assertThat(pageTwo.status()).isEqualTo(200);
            assertThat(((Number) pageOne.body().get("totalElements")).intValue()).isGreaterThanOrEqualTo(600);
            assertThat(pageOne.body().get("totalElements")).isEqualTo(pageTwo.body().get("totalElements"));
            var both = new ArrayList<>(objects(pageOne.body().get("content")));
            both.addAll(objects(pageTwo.body().get("content")));
            assertThat(both).hasSize(200).extracting(row -> row.get("id")).doesNotHaveDuplicates();
        }

        Home mine = home(), other = home();
        var apartment = db.get("Apartment", mine.apartment());
        String buildingId = text(apartment, "buildingId");
        String code = text(apartment, "code");
        var vacant = create("/apartments", map("buildingId", buildingId, "code", unique(), "floorNo", 3, "areaM2", "75.00"));
        // The status stored in the database is not authoritative except when inactive.
        db.update("Apartment", mine.apartment(), map("status", "VACANT"));
        db.update("Apartment", id(vacant), map("status", "OCCUPIED"));
        var occupied = call("GET", "/apartments?buildingId=" + buildingId + "&status=OCCUPIED&sort=areaM2,desc", null, accountant, null);
        assertThat(occupied.status()).isEqualTo(200);
        assertThat(objects(occupied.body().get("content"))).singleElement()
                .satisfies(row -> assertThat(row).containsEntry("id", mine.apartment()).containsEntry("status", "OCCUPIED"));
        var emptyPage = call("GET", "/apartments?buildingId=" + buildingId + "&code=" + code + "&page=1&size=1", null, accountant, null);
        assertThat(emptyPage.body()).containsEntry("totalElements", 1).containsEntry("totalPages", 1);
        assertThat(objects(emptyPage.body().get("content"))).isEmpty();
        var missing = call("GET", "/apartments?buildingId=" + buildingId + "&status=INACTIVE", null, accountant, null);
        assertThat(missing.body()).containsEntry("totalElements", 0).containsEntry("totalPages", 0);

        var person = resident();
        member(mine, person, true);
        String residentToken = token(user("RESIDENT", id(person)));
        var mineOnly = call("GET", "/apartments?size=100", null, residentToken, null);
        assertThat(mineOnly.status()).isEqualTo(200);
        assertThat(objects(mineOnly.body().get("content"))).extracting(row -> row.get("id")).containsExactly(mine.apartment());
        assertThat(call("GET", "/apartments?buildingId=" + db.get("Apartment", other.apartment()).get("buildingId"), null, residentToken, null).body())
                .containsEntry("totalElements", 0);
        var households = call("GET", "/households?sort=closedAt,asc&size=100", null, residentToken, null);
        assertThat(households.status()).isEqualTo(200);
        assertThat(objects(households.body().get("content"))).extracting(row -> row.get("id")).containsExactly(mine.household());
        var buildings = call("GET", "/buildings", null, residentToken, null);
        assertThat(buildings.status()).isEqualTo(200);
        assertThat(objects(buildings.body().get("content"))).extracting(row -> row.get("id")).containsExactly(buildingId);

        // End date is exclusive, but the household may read its own occupancy history.
        db.update("HouseholdApartment", mine.occupancy(), map("validTo", today().toString()));
        var history = call("GET", "/occupancies?householdId=" + mine.household(), null, residentToken, null);
        assertThat(history.status()).isEqualTo(200);
        assertThat(objects(history.body().get("content"))).extracting(row -> row.get("id")).containsExactly(mine.occupancy());
        var current = call("GET", "/occupancies?at=" + today(), null, residentToken, null);
        assertThat(current.body()).containsEntry("totalElements", 0);
        var yesterday = call("GET", "/occupancies?at=" + today().minusDays(1), null, residentToken, null);
        assertThat(yesterday.body()).containsEntry("totalElements", 1);
        assertThat(call("GET", "/apartments", null, residentToken, null).body()).containsEntry("totalElements", 0);
        assertThat(call("GET", "/buildings", null, residentToken, null).body()).containsEntry("totalElements", 0);
        db.update("Apartment", mine.apartment(), map("status", "INACTIVE"));
        var inactive = call("GET", "/apartments?buildingId=" + buildingId + "&status=INACTIVE", null, accountant, null);
        assertThat(objects(inactive.body().get("content"))).extracting(row -> row.get("id")).containsExactly(mine.apartment());
    }

    @Test void changingHeadPreservesHistoryAndDisallowsDuplicateMembership()throws Exception {
        Home home=home();var r1=resident();var r2=resident();member(home,r1,true);var next=member(home,r2,false);
        var reply=call("PUT","/households/"+home.household()+"/head",map("memberId",id(next)),admin,null);assertThat(reply.status()).as(reply.body().toString()).isEqualTo(200);
        var rows=objects(call("GET","/households/"+home.household()+"/members?size=100",null,admin,null).body().get("content"));
        assertThat(rows).hasSize(4);assertThat(rows.stream().filter(m->active(m,today()) && Boolean.TRUE.equals(m.get("isHead"))).count()).isEqualTo(1);
        assertThat(call("POST","/households/"+home.household()+"/members",map("residentId",id(r1),"relationship","X","isHead",false,"validFrom",today().toString()),admin,null).status()).isEqualTo(422);
    }
    @Test void residenceTransferRequiresAnotherApproverAndRollsBackOnConflict()throws Exception {
        Home source=home(),target=home();var r=resident();member(source,r,true);var oldHead=resident();member(target,oldHead,true);
        var manager=user("MANAGER",null);String approver=token(manager);
        var change=create("/residence-changes",map("householdId",source.household(),"residentId",id(r),"targetHouseholdId",target.household(),"changeType","TRANSFER","effectiveFrom",today().toString(),"details",map("relationship","HEAD","isHead",true)));
        assertThat(call("POST","/residence-changes/"+id(change)+"/approve",null,admin,null).status()).isEqualTo(422);
        assertThat(call("POST","/residence-changes/"+id(change)+"/approve",null,approver,null).status()).isEqualTo(422);
        assertThat(db.where("HouseholdMember","residentId",id(r)).stream().filter(m->active(m,today())).findFirst().orElseThrow().get("householdId")).isEqualTo(source.household());
        var valid=create("/residence-changes",map("householdId",source.household(),"residentId",id(r),"targetHouseholdId",target.household(),"changeType","TRANSFER","effectiveFrom",today().toString(),"details",map("relationship","OTHER","isHead",false)));
        assertThat(call("POST","/residence-changes/"+id(valid)+"/approve",null,approver,null).status()).isEqualTo(200);
        assertThat(call("POST","/residence-changes/"+id(valid)+"/approve",null,approver,null).status()).isEqualTo(409);
        assertThat(db.where("HouseholdMember","residentId",id(r)).stream().filter(m->active(m,today())).findFirst().orElseThrow().get("householdId")).isEqualTo(target.household());
    }
    @Test void temporaryAbsenceDoesNotEndMembershipAndCanBeRejected()throws Exception {
        Home home=home();var resident=resident();member(home,resident,true);
        var request=map("householdId",home.household(),"residentId",id(resident),"changeType","TEMPORARY_ABSENCE","effectiveFrom",today().toString(),"effectiveTo",today().plusDays(5).toString(),"details",Map.of());
        var change=create("/residence-changes",request);String approver=token(user("MANAGER",null));
        assertThat(call("POST","/residence-changes/"+id(change)+"/approve",null,approver,null).status()).isEqualTo(200);
        assertThat(db.where("HouseholdMember","residentId",id(resident)).getFirst().get("validTo")).isNull();
        var rejected=create("/residence-changes",request);
        var reply=call("POST","/residence-changes/"+id(rejected)+"/reject",map("reason","Không đủ hồ sơ"),approver,null);
        assertThat(reply.body().get("status")).isEqualTo("REJECTED");assertThat(object(reply.body().get("details")).get("decisionReason")).isEqualTo("Không đủ hồ sơ");
    }
    @Test void temporaryResidenceCreatesNewPersonAtomicallyAndReusesIdentity() throws Exception {
        var home = home();
        var owner = resident();
        member(home, owner, true);
        String residentToken = token(user("RESIDENT", id(owner)));
        String identity = String.format("%012d", Math.abs(UUID.randomUUID().getMostSignificantBits() % 1000000000000L));
        var person = map("fullName", "Khách tạm trú mới", "identityNo", identity,
                "birthDate", "2000-01-01", "phone", "0901234567");
        var body = map("householdId", home.household(), "changeType", "TEMPORARY_RESIDENCE",
                "effectiveFrom", today().toString(), "effectiveTo", today().plusDays(30).toString(),
                "details", map("relationship", "TẠM TRÚ", "isHead", false, "permanentAddress", "Hà Nội", "resident", person));
        var created = call("POST", "/residence-changes", body, residentToken, null);
        assertThat(created.status()).as(created.body().toString()).isEqualTo(201);
        String guestId = text(created.body(), "residentId");
        assertThat(db.where("Resident", "identityNo", identity)).hasSize(1);
        assertThat(db.get("Resident", guestId).get("phone")).isEqualTo("0901234567");
        assertThat(db.where("HouseholdMember", "residentId", guestId)).isEmpty();
        assertThat(call("GET", "/residents/" + guestId, null, residentToken, null).status()).isEqualTo(200);
        var unrelated = resident();
        var existingRequest = new LinkedHashMap<>(body);
        existingRequest.put("residentId", id(unrelated));
        existingRequest.put("details", map("relationship", "TẠM TRÚ", "isHead", false));
        assertThat(call("POST", "/residence-changes", existingRequest, residentToken, null).status()).isEqualTo(201);
        assertThat(call("GET", "/residents/" + id(unrelated), null, residentToken, null).status()).isEqualTo(404);
        assertThat(call("POST", "/residence-changes", body, residentToken, null).status()).isEqualTo(409);
        assertThat(db.where("Resident", "identityNo", identity)).hasSize(1);
        var denied = new LinkedHashMap<>(body);
        denied.put("householdId", home().household());
        assertThat(call("POST", "/residence-changes", denied, residentToken, null).status()).isEqualTo(404);
        var invalidPerson = new LinkedHashMap<>(person);
        invalidPerson.put("identityNo", (identity.startsWith("9") ? "8" : "9") + identity.substring(1));
        invalidPerson.put("fullName", "Khách bị rollback");
        var invalid = new LinkedHashMap<>(body);
        invalid.put("effectiveTo", today().minusDays(1).toString());
        invalid.put("details", map("relationship", "TẠM TRÚ", "isHead", false, "permanentAddress", "Hà Nội", "resident", invalidPerson));
        assertThat(call("POST", "/residence-changes", invalid, residentToken, null).status()).isEqualTo(422);
        assertThat(db.where("Resident", "fullName", "Khách bị rollback")).isEmpty();
        assertThat(call("POST", "/residence-changes/" + id(created.body()) + "/approve", null, admin, null).status()).isEqualTo(200);
        assertThat(db.where("HouseholdMember", "residentId", guestId)).hasSize(1);
    }

    @Test void temporaryResidenceSupportsEarlyEndOverlapChecksAndRichAbsenceDetails()throws Exception {
        Home home=home();var guest=resident();
        var pending=create("/residence-changes",map(
            "householdId",home.household(),
            "residentId",id(guest),
            "changeType","TEMPORARY_RESIDENCE",
            "effectiveFrom",today().toString(),
            "effectiveTo",today().plusDays(30).toString(),
            "details",map(
                "relationship","TẠM TRÚ",
                "isHead",false,
                "permanentAddress","Nam Định",
                "note","Thăm người thân"
            )
        ));
        // Overlapping pending request for the same resident must fail with 409
        var dupPending=map(
            "householdId",home.household(),"residentId",id(guest),"changeType","TEMPORARY_RESIDENCE",
            "effectiveFrom",today().plusDays(1).toString(),"effectiveTo",today().plusDays(10).toString(),
            "details",map("relationship","TẠM TRÚ","isHead",false)
        );
        assertThat(call("POST","/residence-changes",dupPending,admin,null).status()).isEqualTo(409);
        // Manager/Admin can approve temporary residence at reception desk
        var approved=call("POST","/residence-changes/"+id(pending)+"/approve",null,admin,null);
        assertThat(approved.status()).isEqualTo(200);
        var activeMember=db.where("HouseholdMember","residentId",id(guest)).getFirst();
        assertThat(activeMember.get("validTo")).isEqualTo(today().plusDays(30).toString());
        // Temporary resident cannot register temporary absence; must use early end instead
        var invalidAbs=map("householdId",home.household(),"residentId",id(guest),"changeType","TEMPORARY_ABSENCE","effectiveFrom",today().toString(),"effectiveTo",today().plusDays(5).toString(),"details",Map.of("destination","Hà Nội","reason","Công tác"));
        assertThat(call("POST","/residence-changes",invalidAbs,admin,null).status()).isEqualTo(422);
        // End temporary residence early -> updates effectiveTo & HouseholdMember.validTo
        var ended=call("POST","/residence-changes/"+id(pending)+"/end",map("effectiveTo",today().plusDays(5).toString(),"reason","Khách đã rời đi"),admin,null);
        assertThat(ended.status()).isEqualTo(200);
        assertThat(ended.body().get("effectiveTo")).isEqualTo(today().plusDays(5).toString());
        assertThat(object(ended.body().get("details")).get("originalEffectiveTo")).isEqualTo(today().plusDays(30).toString());
        assertThat(db.where("HouseholdMember","residentId",id(guest)).getFirst().get("validTo")).isEqualTo(today().plusDays(5).toString());
        // Rich details on temporary absence works cleanly
        var perm=resident();member(home,perm,false);
        var abs=create("/residence-changes",map("householdId",home.household(),"residentId",id(perm),"changeType","TEMPORARY_ABSENCE","effectiveFrom",today().toString(),"effectiveTo",today().plusDays(15).toString(),"details",map("destination","Đà Nẵng","reason","Công tác")));
        assertThat(call("POST","/residence-changes/"+id(abs)+"/approve",null,admin,null).status()).isEqualTo(200);
        var endedAbs=call("POST","/residence-changes/"+id(abs)+"/end",map("effectiveTo",today().plusDays(3).toString(),"reason","Đã trở về"),admin,null);
        assertThat(endedAbs.status()).isEqualTo(200);
        assertThat(endedAbs.body().get("effectiveTo")).isEqualTo(today().plusDays(3).toString());
    }
    @Test void rateIntervalsAndInvoiceVersionsAreEnforced()throws Exception {
        var fee=fee(true);String ratePath="/fee-types/"+id(fee)+"/rates";
        create(ratePath,map("unitPrice","0.00","effectiveFrom",start(),"effectiveTo",today().toString()));
        create(ratePath,map("unitPrice","10.00","effectiveFrom",today().toString()));
        // Re-entering an unused price on its own start day corrects it in place instead of overlapping.
        var corrected=call("POST",ratePath,map("unitPrice","20.00","effectiveFrom",today().toString()),admin,null);
        assertThat(corrected.status()).isEqualTo(201);assertThat(corrected.body().get("unitPrice")).isEqualTo("20.00");
        assertThat(db.where("FeeRate","feeTypeId",id(fee))).hasSize(2);
        assertThat(call("POST",ratePath,map("unitPrice","30.00","effectiveFrom",start()),admin,null).status()).isEqualTo(422);
        var bill=draft();var line=map("feeTypeId",id(fee),"description","Test","quantity","1.000","unitPrice","10.00");
        line(bill.invoice(),0,line,409);line(bill.invoice(),1,line,201);
        var hugeVersion=HttpRequest.newBuilder(URI.create("http://localhost:"+port+"/api/invoices/"+bill.invoice()+"/lines"))
            .header("Authorization","Bearer "+admin).header("Content-Type","application/json").header("If-Match","\"99999999999999999999999999\"")
            .POST(HttpRequest.BodyPublishers.ofString(contract.json.writeValueAsString(line))).build();
        assertThat(client.send(hugeVersion,HttpResponse.BodyHandlers.ofString()).statusCode()).isEqualTo(409);
        issue(bill);line(bill.invoice(),3,line,409);
        var invoice=call("GET","/invoices/"+bill.invoice(),null,admin,null).body();contract.validate(invoice,object(contract.section("schemas").get("Invoice")),"invoice");
    }
    @Test void paymentsAreAtomicIdempotentAndVoidRestoresBalance()throws Exception {
        var bill=draft();issue(bill);String key=unique();var body=payment(bill,"300.00");
        var first=call("POST","/payments",body,admin,key);assertThat(first.status()).as(first.body().toString()).isEqualTo(201);
        var retry=call("POST","/payments",body,admin,key);assertThat(retry.body()).isEqualTo(first.body());
        assertThat(call("POST","/payments",payment(bill,"301.00"),admin,key).status()).isEqualTo(409);
        var invoice=call("GET","/invoices/"+bill.invoice(),null,admin,null).body();assertThat(invoice.get("status")).isEqualTo("PARTIALLY_PAID");assertThat(invoice.get("outstandingAmount")).isEqualTo("500.00");
        var invalid=payment(bill,"500.00");object(objects(invalid.get("allocations")).getFirst()).put("amount","400.00");
        assertThat(call("POST","/payments",invalid,admin,unique()).status()).isEqualTo(422);
        assertThat(call("POST","/payments",payment(bill,"501.00"),admin,unique()).status()).isEqualTo(409);
        var finalPayment=call("POST","/payments",payment(bill,"500.00"),admin,unique());assertThat(finalPayment.status()).isEqualTo(201);
        assertThat(call("GET","/invoices/"+bill.invoice(),null,admin,null).body().get("status")).isEqualTo("PAID");
        assertThat(call("POST","/payments/"+id(finalPayment.body())+"/void",map("reason","Nhập sai"),admin,unique()).status()).isEqualTo(200);
        assertThat(call("GET","/invoices/"+bill.invoice(),null,admin,null).body().get("outstandingAmount")).isEqualTo("500.00");
        contract.validate(first.body(),object(contract.section("schemas").get("Payment")),"payment");
    }
    @Test void concurrentPaymentsCannotOverCollectAndSameKeyCreatesOnce()throws Exception {
        var bill=draft();issue(bill);var body=payment(bill,"800.00");
        try(var pool=Executors.newFixedThreadPool(2)) {
            var gate=new CountDownLatch(1);var tasks=new ArrayList<Future<Reply>>();
            for(int i=0;i<2;i++)tasks.add(pool.submit(()->{gate.await();return call("POST","/payments",body,admin,unique());}));
            gate.countDown();var statuses=new ArrayList<Integer>();for(var task:tasks)statuses.add(task.get(20,TimeUnit.SECONDS).status());assertThat(statuses).containsExactlyInAnyOrder(201,409);
            var other=draft();issue(other);String key=unique();var sameBody=payment(other,"800.00");
            var one=pool.submit(()->call("POST","/payments",sameBody,admin,key));var two=pool.submit(()->call("POST","/payments",sameBody,admin,key));
            var r1=one.get(20,TimeUnit.SECONDS);var r2=two.get(20,TimeUnit.SECONDS);assertThat(r1.status()).isEqualTo(201);assertThat(r2.status()).isEqualTo(201);assertThat(id(r1.body())).isEqualTo(id(r2.body()));
        }
    }
    @Test void voluntaryContributionCanExceedPledgeAndDoesNotCreateDebt()throws Exception {
        Home home=home();var campaign=create("/contribution-campaigns",map("name","Quỹ vì người nghèo","startDate",start(),"endDate",today().plusDays(5).toString(),"purpose","Đóng góp tự nguyện"));
        var c=create("/contribution-campaigns/"+id(campaign)+"/contributions",map("householdId",home.household(),"pledgedAmount","100.00"));
        var body=map("householdId",home.household(),"channel","CASH","amount","200.00","paidAt",Instant.now().minusSeconds(1).toString(),"allocations",List.of(map("contributionId",id(c),"amount","200.00")));
        var paid=call("POST","/payments",body,admin,unique());
        assertThat(paid.status()).isEqualTo(201);
        assertThat(call("GET","/contributions/"+id(c),null,admin,null).body().get("paidAmount")).isEqualTo("200.00");
        // The receipt names the household's apartment even though no invoice line points at it.
        var snapshot=(Map<?,?>)call("GET","/payments/"+id(paid.body())+"/receipt",null,admin,null).body().get("snapshot");
        assertThat((List<Object>)snapshot.get("apartmentCodes")).containsExactly((Object)text(call("GET","/apartments/"+home.apartment(),null,admin,null).body(),"code"));
        assertThat(call("GET","/invoices?householdId="+home.household(),null,admin,null).body().get("totalElements")).isEqualTo(0);
    }
    @Test void invoiceListTotalsMatchDetailAcrossPaymentsAndScope() throws Exception {
        var bill = draft();
        var person = resident();
        member(bill.home(), person, true);
        var viewer = token(user("RESIDENT", id(person)));
        issue(bill);
        var posted = call("POST", "/payments", payment(bill, "300.00"), admin, unique());
        assertThat(posted.status()).isEqualTo(201);
        var other = draft();
        String path = "/invoices?periodId=" + bill.period() + "&householdId=" + bill.home().household()
                + "&size=1&sort=outstandingAmount,desc";
        var listed = call("GET", path, null, viewer, null);
        assertThat(listed.status()).isEqualTo(200);
        assertThat(listed.body()).containsEntry("totalElements", 1).containsEntry("totalPages", 1);
        var detail = call("GET", "/invoices/" + bill.invoice(), null, viewer, null).body();
        assertThat(objects(listed.body().get("content"))).singleElement().satisfies(row ->
                assertThat(row).isEqualTo(detail).containsEntry("totalAmount", "800.00")
                        .containsEntry("paidAmount", "300.00").containsEntry("outstandingAmount", "500.00"));
        assertThat(call("GET", "/invoices?periodId=" + other.period(), null, viewer, null).body()).containsEntry("totalElements", 0);
        assertThat(call("GET", path + "&page=1", null, viewer, null).body()).containsEntry("totalElements", 1);
        assertThat(call("GET", "/invoices?sort=lines,asc", null, viewer, null).status()).isEqualTo(400);
        assertThat(call("POST", "/payments/" + id(posted.body()) + "/void", map("reason", "Sửa chứng từ"), admin, unique()).status()).isEqualTo(200);
        var after = call("GET", path, null, viewer, null);
        assertThat(objects(after.body().get("content"))).singleElement().satisfies(row ->
                assertThat(row).containsEntry("paidAmount", "0.00").containsEntry("outstandingAmount", "800.00"));
    }

    @Test void largerResidencePageIsBoundedAndOtherEndpointsKeepTheirLimit() throws Exception {
        for (String endpoint : List.of("/apartments", "/households", "/occupancies")) {
            var response = call("GET", endpoint + "?page=0&size=500", null, admin, null);
            assertThat(response.status()).as(endpoint).isEqualTo(200);
            assertThat(response.body()).containsEntry("size", 500);
            assertThat(objects(response.body().get("content"))).hasSize(500);
            assertThat(call("GET", endpoint + "?size=501", null, admin, null).status()).isEqualTo(400);
        }
        assertThat(call("GET", "/buildings?size=500", null, admin, null).status()).isEqualTo(200);
        assertThat(call("GET", "/invoices?size=101", null, admin, null).status()).isEqualTo(400);
    }

    @Test void receiptSnapshotIsImmutableAndPdfShowsVietnameseAndVoidMark()throws Exception {
        var bill=draft();var r=resident();member(bill.home(),r,true);issue(bill);
        var payment=call("POST","/payments",payment(bill,"800.00"),admin,unique()).body();
        var before=call("GET","/payments/"+id(payment)+"/receipt",null,admin,null).body();
        assertThat(call("PATCH","/residents/"+id(r),map("fullName","Tên đã thay đổi"),admin,null).status()).isEqualTo(200);
        assertThat(call("GET","/receipts/"+id(before),null,admin,null).body()).isEqualTo(before);
        assertThat(call("POST","/payments/"+id(payment)+"/void",map("reason","Sửa chứng từ"),admin,unique()).status()).isEqualTo(200);
        var request=HttpRequest.newBuilder(URI.create("http://localhost:"+port+"/api/receipts/"+id(before)+"/pdf")).header("Authorization","Bearer "+admin).GET().build();
        var response=client.send(request,HttpResponse.BodyHandlers.ofByteArray());assertThat(response.statusCode()).isEqualTo(200);
        try(var document=Loader.loadPDF(response.body())) {String text=new PDFTextStripper().getText(document);assertThat(text).contains("HỦY","Bảo trì thang máy",text(r,"fullName")).doesNotContain("Tên đã thay đổi");}
        contract.validate(before,object(contract.section("schemas").get("Receipt")),"receipt");
    }
    @Test void pendingIntentReservesLineAndFailedCommandCanBeRetriedAfterCorrection()throws Exception {
        var bill=draft();issue(bill);
        String actor=text(object(call("GET","/auth/me",null,admin,null).body().get("user")),"id");
        var intent=db.insert("PaymentIntent",map("householdId",bill.home().household(),"createdBy",actor,"providerCode","TEST","merchantOrderId",unique(),"idempotencyKey",unique(),"expectedAmount","800.00","currency","VND","status","PENDING","expiresAt",Instant.now().plusSeconds(300).toString(),"version",0L));
        db.insert("PaymentIntentItem",map("intentId",id(intent),"invoiceLineId",bill.line(),"contributionId",null,"amount","800.00"));
        String key=unique();var body=payment(bill,"800.00");
        var blocked=call("POST","/payments",body,admin,key);assertThat(blocked.status()).isEqualTo(409);assertThat(blocked.body().get("code")).isEqualTo("TARGET_RESERVED");
        db.update("PaymentIntent",id(intent),map("status","EXPIRED"));
        body.put("householdId",home().household());assertThat(call("POST","/payments",body,admin,key).status()).isEqualTo(422);
        body.put("householdId",bill.home().household());assertThat(call("POST","/payments",body,admin,key).status()).isEqualTo(201);
    }
    @Test void householdCloseRequiresEndedResidenceAndMembership()throws Exception {
        Home home=home();var resident=resident();var member=member(home,resident,true);
        assertThat(call("POST","/households/"+home.household()+"/close",map("closedAt",Instant.now().minusSeconds(1).toString()),admin,null).status()).isEqualTo(422);
        assertThat(call("POST","/households/"+home.household()+"/members/"+id(member)+"/end",map("validTo",today().toString()),admin,null).status()).isEqualTo(200);
        assertThat(call("POST","/occupancies/"+home.occupancy()+"/end",map("validTo",today().toString()),admin,null).status()).isEqualTo(200);
        assertThat(call("POST","/households/"+home.household()+"/close",map("closedAt",Instant.now().minusSeconds(1).toString()),admin,null).status()).isEqualTo(200);
        assertThat(call("POST","/households/"+home.household()+"/members",map("residentId",id(resident),"relationship","HEAD","isHead",true,"validFrom",today().toString()),admin,null).status()).isEqualTo(409);
        assertThat(call("GET","/apartments/"+home.apartment(),null,admin,null).body().get("status")).isEqualTo("VACANT");
    }
    Map<String,Object> vehicle(Home home,String plate,String type)throws Exception {
        return create("/vehicles",map("householdId",home.household(),"plateNo",plate,"vehicleType",type,"registeredFrom",start()));
    }
    @Test void vehiclePlatesAreNormalizedAndCannotOverlap()throws Exception {
        Home home=home(),other=home();String digits=unique();
        var bike=vehicle(home,"  29a-"+digits+" ","MOTORBIKE");
        assertThat(bike.get("plateNo")).isEqualTo("29A-"+digits.toUpperCase());
        assertThat(bike.get("registeredTo")).isNull();
        // Same plate typed differently, on another household, while the first registration is open.
        var clash=call("POST","/vehicles",map("householdId",other.household(),"plateNo","29A"+digits,"vehicleType","MOTORBIKE","registeredFrom",today().toString()),admin,null);
        assertThat(clash.status()).as(clash.body().toString()).isEqualTo(422);
        assertThat(call("GET","/vehicles?plateNo=29a"+digits,null,admin,null).body().get("totalElements")).isEqualTo(1);
        assertThat(call("GET","/vehicles?householdId="+home.household(),null,admin,null).body().get("totalElements")).isEqualTo(1);
        assertThat(call("PATCH","/vehicles/"+id(bike),map("registeredTo",start()),admin,null).status()).isEqualTo(422);
        assertThat(call("PATCH","/vehicles/"+id(bike),map("plateNo","-.-"),admin,null).status()).isEqualTo(422);
        assertThat(call("PATCH","/vehicles/"+id(bike),map("registeredTo",today().toString()),admin,null).status()).isEqualTo(200);
        // Once the first registration ended the plate is free again, but reopening the old one now overlaps.
        create("/vehicles",map("householdId",other.household(),"plateNo","29A"+digits,"vehicleType","MOTORBIKE","registeredFrom",today().toString()));
        assertThat(call("PATCH","/vehicles/"+id(bike),map("registeredTo",null),admin,null).status()).isEqualTo(422);
        assertThat(call("PATCH","/vehicles/"+id(bike),map("vehicleType","CAR"),admin,null).status()).isEqualTo(200);
        assertThat(call("PATCH","/vehicles/"+id(bike),map("householdId",other.household()),admin,null).status()).isEqualTo(400);
    }
    @Test void residentsOnlyReadTheirOwnVehiclesAndAccountantsCannotReadAny()throws Exception {
        Home mine=home(),other=home();var r=resident();member(mine,r,true);
        var own=vehicle(mine,"30E-"+unique(),"CAR");var foreign=vehicle(other,"30F-"+unique(),"MOTORBIKE");
        String resident=token(user("RESIDENT",id(r)));
        var list=call("GET","/vehicles?size=100",null,resident,null).body();
        assertThat(list.get("totalElements")).isEqualTo(1);
        assertThat(objects(list.get("content")).getFirst().get("id")).isEqualTo(id(own));
        assertThat(call("GET","/vehicles/"+id(own),null,resident,null).status()).isEqualTo(200);
        assertThat(call("GET","/vehicles/"+id(foreign),null,resident,null).status()).isEqualTo(404);
        assertThat(call("POST","/vehicles",map("householdId",mine.household(),"plateNo","29K-"+unique(),"vehicleType","MOTORBIKE","registeredFrom",start()),resident,null).status()).isEqualTo(403);
        assertThat(call("PATCH","/vehicles/"+id(own),map("registeredTo",today().toString()),resident,null).status()).isEqualTo(403);
        String accountant=token(user("ACCOUNTANT",null));
        assertThat(call("GET","/vehicles",null,accountant,null).status()).isEqualTo(403);
        String manager=token(user("MANAGER",null));
        var created=call("POST","/vehicles",map("householdId",other.household(),"plateNo","29L-"+unique(),"vehicleType","BICYCLE","registeredFrom",start()),manager,null);
        assertThat(created.status()).as(created.body().toString()).isEqualTo(201);
        assertThat(created.response().headers().firstValue("Location")).hasValue("/api/vehicles/"+id(created.body()));
    }
    @Test void householdWithParkedVehicleCannotClose()throws Exception {
        Home home=home();var car=vehicle(home,"30K-"+unique(),"CAR");
        assertThat(call("POST","/occupancies/"+home.occupancy()+"/end",map("validTo",today().toString()),admin,null).status()).isEqualTo(200);
        var closing=map("closedAt",Instant.now().minusSeconds(1).toString());
        assertThat(call("POST","/households/"+home.household()+"/close",closing,admin,null).status()).isEqualTo(422);
        assertThat(call("PATCH","/vehicles/"+id(car),map("registeredTo",today().toString()),admin,null).status()).isEqualTo(200);
        assertThat(call("POST","/households/"+home.household()+"/close",closing,admin,null).status()).isEqualTo(200);
        assertThat(call("POST","/vehicles",map("householdId",home.household(),"plateNo","30M-"+unique(),"vehicleType","CAR","registeredFrom",today().toString()),admin,null).status()).isEqualTo(422);
        assertThat(call("PATCH","/vehicles/"+id(car),map("registeredTo",null),admin,null).status()).isEqualTo(422);
    }
    @Test void decimalSortingAndResidenceDetailsFollowContract()throws Exception {
        var home=home();var fee=fee(true);
        create("/fee-types/"+id(fee)+"/rates",map("unitPrice","200.00","effectiveFrom",start(),"effectiveTo",today().toString()));
        create("/fee-types/"+id(fee)+"/rates",map("unitPrice","1000.00","effectiveFrom",today().toString()));
        var rows=objects(call("GET","/fee-types/"+id(fee)+"/rates?sort=unitPrice,asc",null,admin,null).body().get("content"));
        assertThat(rows.stream().map(r->r.get("unitPrice"))).containsExactly("200.00","1000.00");
        var resident=resident();member(home,resident,true);
        var second=resident();
        assertThat(call("POST","/households/"+home.household().toUpperCase(Locale.ROOT)+"/members",map("residentId",id(second).toUpperCase(Locale.ROOT),"relationship","OTHER","isHead",false,"validFrom",start()),admin,null).status()).isEqualTo(201);
        var request=map("householdId",home.household(),"residentId",id(resident),"changeType","TEMPORARY_ABSENCE","effectiveFrom",today().toString(),"effectiveTo",today().plusDays(1).toString(),"details",map("unknown",true));
        assertThat(call("POST","/residence-changes",request,admin,null).status()).isEqualTo(422);
    }
    @Test void maintenanceAllocationConservesDongAndFundTracksReceiptsAndExpenses()throws Exception {
        var homes=List.of(home(),home(),home());
        var fund=create("/maintenance-funds",map("code",unique(),"name","Quỹ bảo trì","openingBalance","0.00","openingDate",start()));
        var fee=create("/fee-types",map("code",unique(),"name","Sửa thang máy","basis","PER_APARTMENT","mandatory",true,"active",true));
        var period=create("/billing-periods",map("code",unique(),"startDate",start(),"endDate",today().toString(),"snapshotDate",today().toString(),"dueDate",today().plusDays(7).toString()));
        var request=map("fundId",id(fund),"periodId",id(period),"feeTypeId",id(fee),"description","Sửa thang máy","allocationBasis","EQUAL","totalCost","100.00","occupancyIds",homes.stream().map(Home::occupancy).toList());
        String key=unique();var reply=call("POST","/maintenance-rounds",request,admin,key);assertThat(reply.status()).as(reply.body().toString()).isEqualTo(201);
        var allocations=objects(reply.body().get("allocations"));assertThat(allocations.stream().map(a->decimal(a.get("amount"))).reduce(java.math.BigDecimal.ZERO,java.math.BigDecimal::add)).isEqualByComparingTo("100.00");
        assertThat(allocations.stream().map(a->a.get("amount"))).containsExactlyInAnyOrder("34.00","33.00","33.00");
        assertThat(call("POST","/maintenance-rounds",request,admin,key).body()).isEqualTo(reply.body());
        contract.validate(reply.body(),object(contract.section("schemas").get("MaintenanceRound")),"round");
        assertThat(call("POST","/billing-periods/"+id(period)+"/issue",null,admin,unique()).status()).isEqualTo(200);
        List<Map<String,Object>> payments=new ArrayList<>();
        for(var allocation:allocations) {
            var occupancy=db.get("HouseholdApartment",allocation.get("occupancyId"));
            var body=map("householdId",occupancy.get("householdId"),"channel","CASH","amount",allocation.get("amount"),"paidAt",Instant.now().minusSeconds(1).toString(),"allocations",List.of(map("invoiceLineId",allocation.get("invoiceLineId"),"amount",allocation.get("amount"))));
            var paid=call("POST","/payments",body,admin,unique());assertThat(paid.status()).isEqualTo(201);payments.add(paid.body());
        }
        var expense=map("amount","90.00","spentAt",Instant.now().minusSeconds(1).toString(),"description","Chi sửa chữa");String expenseKey=unique();
        assertThat(call("POST","/maintenance-funds/"+id(fund)+"/expenses",expense,admin,expenseKey).status()).isEqualTo(201);
        assertThat(call("POST","/maintenance-funds/"+id(fund)+"/expenses",expense,admin,expenseKey).status()).isEqualTo(201);
        var balance=call("GET","/maintenance-funds/"+id(fund),null,admin,null).body();assertThat(balance.get("balance")).isEqualTo("10.00");assertThat(balance.get("collectedAmount")).isEqualTo("100.00");
        contract.validate(balance,object(contract.section("schemas").get("MaintenanceFund")),"fund");
        expense.put("amount","11.00");assertThat(call("POST","/maintenance-funds/"+id(fund)+"/expenses",expense,admin,unique()).status()).isEqualTo(422);
        assertThat(call("POST","/payments/"+id(payments.getFirst())+"/void",map("reason","Sửa ghi nhận"),admin,unique()).status()).isEqualTo(422);
        assertThat(call("GET","/maintenance-funds/"+id(fund)+"/expenses",null,admin,null).body().get("totalElements")).isEqualTo(1);
    }
    @Test void maintenanceAreaWeightsAndInvalidOccupancyRollbackWholeRound()throws Exception {
        Home a=home(),b=home();assertThat(call("PATCH","/apartments/"+a.apartment(),map("areaM2","40.00"),admin,null).status()).isEqualTo(200);
        var fund=create("/maintenance-funds",map("code",unique(),"name","Quỹ sửa chữa","openingBalance","1000.00","openingDate",start()));
        var fee=create("/fee-types",map("code",unique(),"name","Sửa máy bơm","basis","PER_APARTMENT","mandatory",true,"active",true));
        var period=create("/billing-periods",map("code",unique(),"startDate",start(),"endDate",today().toString(),"snapshotDate",today().toString(),"dueDate",today().plusDays(7).toString()));
        var body=map("fundId",id(fund),"periodId",id(period),"feeTypeId",id(fee),"description","Sửa máy bơm","allocationBasis","PER_M2","totalCost","120.00","occupancyIds",List.of(a.occupancy(),b.occupancy()));
        var round=call("POST","/maintenance-rounds",body,admin,unique());assertThat(round.status()).as(round.body().toString()).isEqualTo(201);
        for(var allocation:objects(round.body().get("allocations")))assertThat(allocation.get("amount")).isEqualTo(a.occupancy().equals(allocation.get("occupancyId"))?"40.00":"80.00");
        body.put("occupancyIds",List.of(a.occupancy(),UUID.randomUUID().toString()));
        assertThat(call("POST","/maintenance-rounds",body,admin,unique()).status()).isEqualTo(404);
        assertThat(call("GET","/maintenance-rounds?fundId="+id(fund),null,admin,null).body().get("totalElements")).isEqualTo(1);
        String residentToken=token(user("RESIDENT",null));assertThat(call("GET","/maintenance-funds",null,residentToken,null).status()).isEqualTo(403);
    }
    String cccd(){return String.format("%012d",Math.abs(UUID.randomUUID().getLeastSignificantBits()%1_000_000_000_000L));}
    static final String REGISTER_PASSWORD="Register-test-password!";
    static final String REGISTER_PHONE="0912345678";
    Map<String,Object> registration(String identityNo){return map("identityNo",identityNo,"phone",REGISTER_PHONE,"password",REGISTER_PASSWORD);}
    Reply register(Map<String,Object> body)throws Exception {db.jdbc().update("DELETE FROM login_attempt");return call("POST","/auth/register",body,null,null);}
    Map<String,Object> residentWithCccd(String identityNo)throws Exception {return residentWithCccd(identityNo,REGISTER_PHONE);}
    Map<String,Object> residentWithCccd(String identityNo,String phone)throws Exception {return create("/residents",map("fullName","Cư Dân "+unique(),"birthDate","1985-05-05","gender","FEMALE","identityNo",identityNo,"phone",phone));}
    @Test void residentClaimsPreloadedRecordWithCccdAndCanLogInImmediately()throws Exception {
        var home=home();String identityNo=cccd();var resident=residentWithCccd(identityNo);member(home,resident,true);
        var reply=register(registration(identityNo));
        assertThat(reply.status()).as(reply.body().toString()).isEqualTo(201);
        contract.validate(reply.body(),object(contract.section("schemas").get("RegistrationReceipt")),"receipt");
        assertThat(reply.body()).containsEntry("username",identityNo).containsEntry("status","ACTIVE");
        var user=db.where("AppUser","username",identityNo).getFirst();
        assertThat(text(user,"residentId")).isEqualTo(id(resident));assertThat(user.get("displayName")).isEqualTo(resident.get("fullName"));
        var login=call("POST","/auth/login",map("username",identityNo,"password",REGISTER_PASSWORD),null,null);assertThat(login.status()).isEqualTo(200);
        var profile=object(login.body().get("profile"));
        assertThat(objects(profile.get("roles")).stream().map(r->text(r,"code")).toList()).containsExactly("RESIDENT");
        assertThat(profile.get("householdIds")).isEqualTo(List.of(home.household()));
        var again=register(registration(identityNo));
        assertThat(again.status()).isEqualTo(409);assertThat(text(again.body(),"message")).contains("đã có tài khoản");
    }
    @Test void registrationRejectsUnknownCccdResidentsWithAccountsAndExtraFields()throws Exception {
        int accounts=db.all("AppUser").size();
        var unknown=register(registration(cccd()));
        assertThat(unknown.status()).isEqualTo(404);assertThat(text(unknown.body(),"message")).contains("CCCD chưa được đăng ký tài khoản");
        assertThat(register(registration("12345")).status()).isEqualTo(400);
        var extra=registration(cccd());extra.put("username","chosen-name");assertThat(register(extra).status()).isEqualTo(400);
        assertThat(register(map("identityNo",cccd())).status()).isEqualTo(400);
        var noPhone=registration(cccd());noPhone.remove("phone");assertThat(register(noPhone).status()).isEqualTo(400);
        assertThat(db.all("AppUser")).hasSize(accounts);
        String identityNo=cccd();var resident=residentWithCccd(identityNo);user("RESIDENT",id(resident));
        assertThat(register(registration(identityNo)).status()).as("staff already created an account for this resident").isEqualTo(409);
    }
    @Test void registrationRequiresThePhoneNumberOnFile()throws Exception {
        String identityNo=cccd();residentWithCccd(identityNo);
        var wrongPhone=registration(identityNo);wrongPhone.put("phone","0999999999");
        var reply=register(wrongPhone);
        assertThat(reply.status()).isEqualTo(422);assertThat(text(reply.body(),"message")).contains("Số điện thoại không khớp");
        assertThat(db.where("AppUser","username",identityNo)).isEmpty();
        String noPhoneOnFile=cccd();residentWithCccd(noPhoneOnFile,null);
        assertThat(register(registration(noPhoneOnFile)).status()).as("a record without a phone cannot be claimed").isEqualTo(422);
        String formatted=cccd();residentWithCccd(formatted,"+84 912 345 678");
        assertThat(register(registration(formatted)).status()).as("staff-entered formatting still matches").isEqualTo(201);
        assertThat(register(registration(identityNo)).status()).isEqualTo(201);
    }
    @Test void registrationThrottlesEachClientIncludingRejectedAttempts()throws Exception {
        db.jdbc().update("DELETE FROM login_attempt");
        for(int i=0;i<5;i++)assertThat(call("POST","/auth/register",registration(cccd()),null,null).status()).isEqualTo(404);
        String identityNo=cccd();residentWithCccd(identityNo);
        assertThat(call("POST","/auth/register",registration(identityNo),null,null).status()).isEqualTo(429);
        db.jdbc().update("DELETE FROM login_attempt");
    }
    @Test void onlyActiveHeadAddsFamilyMembersAndTheyGetNoAccount()throws Exception {
        var home=home();var headResident=resident();member(home,headResident,true);var memberResident=resident();member(home,memberResident,false);
        String head=token(user("RESIDENT",id(headResident))),nonHead=token(user("RESIDENT",id(memberResident)));
        var person=map("fullName","Bé "+unique(),"birthDate","2015-02-02","gender","MALE","relationship","CON");
        int accounts=db.all("AppUser").size();
        var added=call("POST","/households/"+home.household()+"/family-members",person,head,null);
        assertThat(added.status()).as(added.body().toString()).isEqualTo(201);assertThat(added.body().get("isHead")).isEqualTo(false);
        assertThat(added.response().headers().firstValue("Location").orElse("")).isEqualTo("/api/households/"+home.household());
        assertThat(db.all("AppUser")).hasSize(accounts);
        assertThat(db.get("HouseholdMember",id(added.body())).get("validFrom")).isEqualTo(today().toString());
        assertThat(call("POST","/households/"+home.household()+"/family-members",person,nonHead,null).status()).isEqualTo(403);
        var other=home();assertThat(call("POST","/households/"+other.household()+"/family-members",person,head,null).status()).isEqualTo(403);
        assertThat(call("POST","/households/"+home.household()+"/family-members",person,admin,null).status()).isEqualTo(403);
        var promoted=new LinkedHashMap<>(person);promoted.put("relationship","CHỦ HỘ");assertThat(call("POST","/households/"+home.household()+"/family-members",promoted,head,null).status()).isEqualTo(400);
        var badId=new LinkedHashMap<>(person);badId.put("identityNo","12345");assertThat(call("POST","/households/"+home.household()+"/family-members",badId,head,null).status()).isEqualTo(400);
        var badPhone=new LinkedHashMap<>(person);badPhone.put("phone","123");assertThat(call("POST","/households/"+home.household()+"/family-members",badPhone,head,null).status()).isEqualTo(400);
        assertThat(call("POST","/residents",map("fullName","X","birthDate","2000-01-01","gender","MALE"),head,null).status()).isEqualTo(403);
    }
    @Test void loginThrottlePersistsFailedAttemptsAndCorsAllowsCommandHeaders()throws Exception {
        String name="unknown-"+unique();
        for(int i=0;i<5;i++)assertThat(call("POST","/auth/login",map("username",name,"password","wrong"),null,null).status()).isEqualTo(401);
        assertThat(call("POST","/auth/login",map("username",name,"password","wrong"),null,null).status()).isEqualTo(429);
        var req=HttpRequest.newBuilder(URI.create("http://localhost:"+port+"/api/payments")).header("Origin","http://localhost:5173").header("Access-Control-Request-Method","POST").header("Access-Control-Request-Headers","authorization,content-type,idempotency-key,if-match").method("OPTIONS",HttpRequest.BodyPublishers.noBody()).build();
        var res=client.send(req,HttpResponse.BodyHandlers.ofString());assertThat(res.statusCode()).isEqualTo(200);assertThat(res.headers().firstValue("Access-Control-Allow-Headers").orElse("")).containsIgnoringCase("idempotency-key");
    }
}
