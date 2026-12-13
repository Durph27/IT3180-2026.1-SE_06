package com.bluemoon.backend;

import com.bluemoon.backend.api.Contract;
import com.bluemoon.backend.repository.DomainStore;
import java.net.URI;
import java.net.http.*;
import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import static org.assertj.core.api.Assertions.*;
import static com.bluemoon.backend.api.Values.*;

/** Tickets and evidence files, run against the grants the application seeds itself. */
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties={
    "spring.datasource.url=jdbc:h2:mem:tickets;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa","spring.datasource.password=",
    "app.bootstrap.password=Ticket-tests-password!",
    "logging.level.root=WARN"
})
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class TicketTests {
    @LocalServerPort int port;
    @Autowired Contract contract;
    @Autowired DomainStore db;
    private final HttpClient client=HttpClient.newHttpClient();
    private final Map<String,String> roleIds=new HashMap<>();
    record Reply(int status,Map<String,Object> body,HttpResponse<byte[]> response){}
    record Account(String id,String token){}
    private String admin,householdA,householdB;
    private Account manager,accountant,authority,residentA,residentB;
    private static final byte[] PNG={(byte)0x89,'P','N','G',0x0D,0x0A,0x1A,0x0A,0,0,0,0x0D,'I','H','D','R',1,2,3,4};

    @BeforeAll void setUp() throws Exception {
        admin=login("admin","Ticket-tests-password!");
        for(var role:objects(call("GET","/roles?size=100",null,admin).body().get("content")))roleIds.put(text(role,"code"),text(role,"id"));
        manager=account("MANAGER",null);accountant=account("ACCOUNTANT",null);authority=account("AUTHORITY",null);
        String building=created(call("POST","/buildings",map("code",unique(),"name","BlueMoon","address","Hà Nội"),manager.token()));
        householdA=household(building);householdB=household(building);
        residentA=account("RESIDENT",head(householdA));residentB=account("RESIDENT",head(householdB));
    }

    @Test void residentSendsEvidenceAndOnlyTheirHouseholdAndBoardSeeIt() throws Exception {
        var reply=call("POST","/tickets",ticket(householdA,"DATA_CORRECTION",List.of(file("cccd.png","image/png",PNG))),residentA.token());
        assertThat(reply.status()).as(reply.body().toString()).isEqualTo(201);
        String ticket=text(reply.body(),"id");
        assertThat(reply.response().headers().firstValue("Location")).contains("/api/tickets/"+ticket);
        assertThat(reply.body()).containsEntry("status","OPEN").containsEntry("createdBy",residentA.id()).containsEntry("category","DATA_CORRECTION");
        var attachments=objects(reply.body().get("attachments"));
        assertThat(attachments).singleElement().satisfies(a->assertThat(a).containsEntry("fileName","cccd.png").containsEntry("sizeBytes",PNG.length));
        assertThat(objects(call("GET","/tickets/"+ticket+"/updates",null,residentA.token()).body().get("content")))
            .singleElement().satisfies(u->assertThat(u).containsEntry("newStatus","OPEN"));

        var download=raw("/tickets/"+ticket+"/attachments/"+text(attachments.getFirst(),"id"),residentA.token());
        assertThat(download.statusCode()).isEqualTo(200);
        assertThat(download.body()).isEqualTo(PNG);
        assertThat(download.headers().firstValue("Content-Type")).contains("image/png");
        assertThat(download.headers().firstValue("X-Content-Type-Options")).contains("nosniff");

        assertThat(call("GET","/tickets/"+ticket,null,residentB.token()).status()).isEqualTo(404);
        assertThat(raw("/tickets/"+ticket+"/attachments/"+text(attachments.getFirst(),"id"),residentB.token()).statusCode()).isEqualTo(404);
        assertThat(ids(call("GET","/tickets?size=100",null,residentB.token()))).doesNotContain(ticket);
        assertThat(call("POST","/tickets",ticket(householdB,"INCIDENT",List.of()),residentA.token()).status()).isEqualTo(404);

        assertThat(ids(call("GET","/tickets?category=DATA_CORRECTION&size=100",null,manager.token()))).contains(ticket);
        assertThat(call("GET","/tickets",null,accountant.token()).status()).isEqualTo(403);
        assertThat(call("GET","/tickets",null,authority.token()).status()).isEqualTo(403);

        String audit=db.where("AuditLog","entityId",ticket).toString();
        assertThat(audit).contains("[FILE").doesNotContain(Base64.getEncoder().encodeToString(PNG));
    }

    @Test void uploadsAreCheckedBeforeAnythingIsStored() throws Exception {
        var noCategory=ticket(householdA,"INCIDENT",List.of());noCategory.remove("category");
        assertThat(call("POST","/tickets",noCategory,residentA.token()).status()).isEqualTo(400);
        byte[] svg="<svg onload=alert(1)>".getBytes();
        assertThat(call("POST","/tickets",ticket(householdA,"INCIDENT",List.of(file("a.png","image/png",svg))),residentA.token()).status()).isEqualTo(422);
        assertThat(call("POST","/tickets",ticket(householdA,"INCIDENT",List.of(file("a.svg","image/svg+xml",svg))),residentA.token()).status()).isEqualTo(400);
        var four=Collections.nCopies(4,file("a.png","image/png",PNG));
        assertThat(call("POST","/tickets",ticket(householdA,"INCIDENT",four),residentA.token()).status()).isEqualTo(400);
        byte[] big=Arrays.copyOf(PNG,5*1024*1024+1);
        assertThat(call("POST","/tickets",ticket(householdA,"INCIDENT",List.of(file("big.png","image/png",big))),residentA.token()).status()).isEqualTo(422);
        var notBase64=map("fileName","a.png","contentType","image/png","dataBase64","???");
        assertThat(call("POST","/tickets",ticket(householdA,"INCIDENT",List.of(notBase64)),residentA.token()).status()).isEqualTo(400);
        var named=call("POST","/tickets",ticket(householdA,"INCIDENT",List.of(file("C:\\Users\\x\\..\\ảnh \"lỗi\".png","image/png",PNG))),residentA.token());
        assertThat(text(objects(named.body().get("attachments")).getFirst(),"fileName")).isEqualTo("ảnh lỗi.png");
    }

    @Test void boardAcceptsResolvesAndResidentConfirms() throws Exception {
        String ticket=open();
        assertThat(update(ticket,"IN_PROGRESS","Tôi tự nhận",residentA).status()).isEqualTo(422);
        assertThat(update(ticket,"OPEN","Bổ sung: thang máy B tầng 12",residentA).status()).isEqualTo(201);
        assertThat(call("PUT","/tickets/"+ticket+"/assignee",map("assignedTo",accountant.id()),manager.token()).status()).isEqualTo(422);
        assertThat(call("PUT","/tickets/"+ticket+"/assignee",map("assignedTo",manager.id()),residentA.token()).status()).isEqualTo(403);

        var assigned=call("PUT","/tickets/"+ticket+"/assignee",map("assignedTo",manager.id()),manager.token());
        assertThat(assigned.status()).as(assigned.body().toString()).isEqualTo(200);
        assertThat(assigned.body()).containsEntry("status","IN_PROGRESS").containsEntry("assignedTo",manager.id());
        assertThat(update(ticket,"RESOLVED","Đã thay cáp thang máy",manager).status()).isEqualTo(201);
        assertThat(update(ticket,"OPEN","Sai bước",manager).status()).isEqualTo(409);
        assertThat(update(ticket,"CLOSED","Đã kiểm tra, cảm ơn BQL",residentA).status()).isEqualTo(201);

        assertThat(status(ticket)).isEqualTo("CLOSED");
        assertThat(update(ticket,"CLOSED","Thêm",residentA).status()).isEqualTo(409);
        assertThat(call("PUT","/tickets/"+ticket+"/assignee",map("assignedTo",null),manager.token()).status()).isEqualTo(409);
        var history=objects(call("GET","/tickets/"+ticket+"/updates?sort=createdAt,asc&size=100",null,residentA.token()).body().get("content"));
        assertThat(history.stream().map(u->text(u,"newStatus")).toList()).containsExactly("OPEN","OPEN","IN_PROGRESS","RESOLVED","CLOSED");
    }

    @Test void boardRejectsWithReasonAndAcceptingAssignsTheHandler() throws Exception {
        String rejected=open();
        assertThat(update(rejected,"REJECTED","",manager).status()).isEqualTo(400);
        assertThat(update(rejected,"REJECTED","Không thuộc phạm vi BQL",manager).status()).isEqualTo(201);
        assertThat(status(rejected)).isEqualTo("REJECTED");
        assertThat(update(rejected,"REJECTED","Vì sao?",residentA).status()).isEqualTo(409);

        String accepted=open();
        assertThat(update(accepted,"IN_PROGRESS","Đã tiếp nhận xử lý",manager).status()).isEqualTo(201);
        assertThat(call("GET","/tickets/"+accepted,null,manager.token()).body()).containsEntry("assignedTo",manager.id());
        assertThat(update(accepted,"RESOLVED","Xong",manager).status()).isEqualTo(201);
        assertThat(update(accepted,"IN_PROGRESS","Cư dân báo vẫn còn lỗi",manager).status()).isEqualTo(201);
        assertThat(status(accepted)).isEqualTo("IN_PROGRESS");
    }

    private String open() throws Exception { return created(call("POST","/tickets",ticket(householdA,"INCIDENT",List.of()),residentA.token())); }
    private String status(String ticket) throws Exception { return text(call("GET","/tickets/"+ticket,null,manager.token()).body(),"status"); }
    private Reply update(String ticket,String status,String comment,Account by) throws Exception {
        return call("POST","/tickets/"+ticket+"/updates",map("newStatus",status,"comment",comment),by.token());
    }
    private Map<String,Object> ticket(String household,String category,List<?> files) {
        return map("householdId",household,"category",category,"title","Thang máy kêu to","description","Thang máy B kêu to khi lên tầng 12.","attachments",files);
    }
    private Map<String,Object> file(String name,String type,byte[] content) {
        return map("fileName",name,"contentType",type,"dataBase64",Base64.getEncoder().encodeToString(content));
    }
    private List<String> ids(Reply reply) { return objects(reply.body().get("content")).stream().map(t->text(t,"id")).toList(); }
    private String household(String building) throws Exception {
        String apartment=created(call("POST","/apartments",map("buildingId",building,"code",unique(),"floorNo",12,"areaM2","78.50"),manager.token()));
        String household=created(call("POST","/households",map("code",unique()),manager.token()));
        created(call("POST","/occupancies",map("householdId",household,"apartmentId",apartment,"validFrom",today().minusMonths(1).toString()),manager.token()));
        return household;
    }
    private String head(String household) throws Exception {
        String resident=created(call("POST","/residents",map("fullName","Nguyễn Văn "+unique(),"birthDate","1980-05-12","gender","MALE","identityNo",unique()),manager.token()));
        created(call("POST","/households/"+household+"/members",map("residentId",resident,"relationship","HEAD","isHead",true,"validFrom",today().minusMonths(1).toString()),manager.token()));
        return resident;
    }
    private Account account(String role,String residentId) throws Exception {
        String username="u"+unique();
        String id=created(call("POST","/users",map("username",username,"displayName","Test "+role,"password","User-test-password!","residentId",residentId),admin));
        assertThat(call("PUT","/users/"+id+"/roles",map("roleIds",List.of(roleIds.get(role))),admin).status()).isEqualTo(200);
        return new Account(id,login(username,"User-test-password!"));
    }
    private String unique() { return UUID.randomUUID().toString().substring(0,8); }
    private String created(Reply reply) {
        assertThat(reply.status()).as(reply.body().toString()).isEqualTo(201);
        return text(reply.body(),"id");
    }
    private String login(String username,String password) throws Exception {
        var reply=call("POST","/auth/login",map("username",username,"password",password),null);
        assertThat(reply.status()).as(reply.body().toString()).isEqualTo(200);
        return text(reply.body(),"accessToken");
    }
    private HttpResponse<byte[]> raw(String path,String token) throws Exception {
        var request=HttpRequest.newBuilder(URI.create("http://localhost:"+port+"/api"+path)).header("Authorization","Bearer "+token).GET().build();
        return client.send(request,HttpResponse.BodyHandlers.ofByteArray());
    }
    private Reply call(String method,String path,Object body,String token) throws Exception {
        var request=HttpRequest.newBuilder(URI.create("http://localhost:"+port+"/api"+path)).header("Content-Type","application/json");
        if(token!=null)request.header("Authorization","Bearer "+token);
        request.method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(contract.json.writeValueAsString(body)));
        var response=client.send(request.build(),HttpResponse.BodyHandlers.ofByteArray());
        Object parsed=response.body().length==0?Map.of():contract.json.readValue(response.body(),Object.class);
        return new Reply(response.statusCode(),parsed instanceof List<?>?map("items",parsed):object(parsed),response);
    }
}
