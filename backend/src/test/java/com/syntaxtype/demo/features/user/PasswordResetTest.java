package com.syntaxtype.demo.features.user;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jayway.jsonpath.JsonPath;
import com.syntaxtype.demo.core.enums.Role;
import com.syntaxtype.demo.core.security.CustomUserDetails;
import com.syntaxtype.demo.features.user.entity.User;
import com.syntaxtype.demo.features.user.repository.UserRepository;
import com.syntaxtype.demo.features.user.service.PasswordResetService;
import com.syntaxtype.demo.support.TestAccounts;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Resetting someone else's password: POST /api/users/{id}/password-reset.
 *
 * The caller is a mocked principal, but the account being reset always signs in
 * through /api/auth/login with real tokens, so JwtAuthFilter and the login
 * throttle run as they do in production. Those are what a reset must change:
 * old sessions end, a lockout lifts, and the next sign-in is flagged so the
 * account has to choose a new password.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@DisplayName("Resetting a password")
class PasswordResetTest {

    private static final String ORIGINAL = "original-pass-1";
    private static final String CHOSEN = "chosen-pass-2";
    private static final String TEMPORARY = "[abcdefghjkmnpqrstuvwxyz23456789]{10}";

    private static final String OWN_ACCOUNT = "Use Change password for your own account.";
    private static final String ADMIN_ACCOUNT = "An admin's password can't be reset here.";
    private static final String NOT_YOUR_STUDENT = "You can only reset passwords for students in your classes.";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    private User admin;
    private User teacher;
    private User student;
    private long classroomId;

    @BeforeEach
    void studentInTeachersClass() throws Exception {
        admin = saveUser("pr-admin-", Role.ADMIN);
        teacher = register("/api/auth/register/teacher", "pr-t-");
        student = register("/api/auth/register/student", "pr-s-");
        Map<String, Object> classroom = createClass(teacher);
        classroomId = ((Number) classroom.get("classroomId")).longValue();
        join(student, (String) classroom.get("classCode"));
    }

    private RequestPostProcessor as(User user) {
        CustomUserDetails principal = new CustomUserDetails(user);
        return authentication(
                new UsernamePasswordAuthenticationToken(principal, "n/a", principal.getAuthorities()));
    }

    private User saveUser(String prefix, Role role) {
        User u = new User();
        u.setUsername(prefix + System.nanoTime());
        u.setEmail(u.getUsername() + "@example.invalid");
        u.setPassword(passwordEncoder.encode(ORIGINAL));
        u.setUserRole(role);
        return TestAccounts.save(userRepository, u);
    }

    private String json(Object body) throws Exception {
        return objectMapper.writeValueAsString(body);
    }

    /** Registered the way the app does it, so the account gets its profile row; a teacher then finishes setup. */
    private User register(String path, String prefix) throws Exception {
        String name = prefix + System.nanoTime();
        Map<String, Object> account = Map.of("username", name, "email", name + "@example.invalid", "password", ORIGINAL);
        mockMvc.perform(post(path).contentType(APPLICATION_JSON).content(json(account)).with(as(admin)))
                .andExpect(status().isCreated());
        return TestAccounts.finishSetup(userRepository, userRepository.findByUsername(name).orElseThrow());
    }

    private Map<String, Object> createClass(User owner) throws Exception {
        String body = mockMvc.perform(post("/api/classes").contentType(APPLICATION_JSON)
                        .content(json(Map.of("name", "Section A", "description", "")))
                        .with(as(owner)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readValue(body, new TypeReference<>() {});
    }

    private void join(User who, String classCode) throws Exception {
        mockMvc.perform(post("/api/classes/join").contentType(APPLICATION_JSON)
                        .content(json(Map.of("classCode", classCode)))
                        .with(as(who)))
                .andExpect(status().isOk());
    }

    private ResultActions reset(User account, User caller) throws Exception {
        return reset(account.getUserId(), caller);
    }

    private ResultActions reset(long userId, User caller) throws Exception {
        return mockMvc.perform(post("/api/users/{id}/password-reset", userId).with(as(caller)));
    }

    private static String temporaryFrom(ResultActions result) throws Exception {
        return JsonPath.read(result.andReturn().getResponse().getContentAsString(), "$.temporaryPassword");
    }

    private ResultActions login(User account, String password) throws Exception {
        return mockMvc.perform(post("/api/auth/login").contentType(APPLICATION_JSON)
                .content(json(Map.of("email", account.getEmail(), "password", password))));
    }

    private String tokenFor(User account, String password) throws Exception {
        String body = login(account, password).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return JsonPath.read(body, "$.token");
    }

    private ResultActions probe(String token) throws Exception {
        return mockMvc.perform(get("/api/health").header("Authorization", "Bearer " + token));
    }

    private static boolean temporaryClaim(String token) {
        String payload = new String(Base64.getUrlDecoder().decode(token.split("\\.")[1]), StandardCharsets.UTF_8);
        return JsonPath.read(payload, "$.isTempPassword");
    }

    private boolean storedAsTemporary(User account) {
        return userRepository.findByUserId(account.getUserId()).orElseThrow().isTempPassword();
    }

    @Nested
    @DisplayName("by an admin")
    class ByAdmin {

        @Test
        @DisplayName("gives a student a temporary password that signs in, flagged, and sent once")
        void student() throws Exception {
            // Exactly the endpoint's own header, not Spring Security's default, which
            // also says no-store today but could be switched off for the whole app.
            ResultActions result = reset(student, admin)
                    .andExpect(status().isOk())
                    .andExpect(header().string("Cache-Control", "no-store"));
            String temporary = temporaryFrom(result);

            assertThat(temporary).matches(TEMPORARY);
            assertThat(temporaryClaim(tokenFor(student, temporary))).isTrue();
            assertThat(storedAsTemporary(student)).isTrue();
            login(student, ORIGINAL).andExpect(status().isUnauthorized());
        }

        @Test
        @DisplayName("can reset a teacher's password")
        void teacher() throws Exception {
            String temporary = temporaryFrom(reset(teacher, admin).andExpect(status().isOk()));

            assertThat(temporaryClaim(tokenFor(teacher, temporary))).isTrue();
        }

        @Test
        @DisplayName("can't reset another admin's password, which keeps working")
        void otherAdmin() throws Exception {
            User other = saveUser("pr-admin2-", Role.ADMIN);

            reset(other, admin).andExpect(status().isForbidden()).andExpect(jsonPath("$.message").value(ADMIN_ACCOUNT));

            login(other, ORIGINAL).andExpect(status().isOk());
        }

        @Test
        @DisplayName("is pointed to Change password for their own account")
        void ownAccount() throws Exception {
            reset(admin, admin).andExpect(status().isBadRequest()).andExpect(jsonPath("$.message").value(OWN_ACCOUNT));

            login(admin, ORIGINAL).andExpect(status().isOk());
        }

        @Test
        @DisplayName("gets a 404 for an account that doesn't exist")
        void missing() throws Exception {
            reset(Long.MAX_VALUE, admin).andExpect(status().isNotFound());
        }
    }

    @Nested
    @DisplayName("by a teacher")
    class ByTeacher {

        @Test
        @DisplayName("works for a student in one of their classes")
        void ownStudent() throws Exception {
            String temporary = temporaryFrom(reset(student, teacher).andExpect(status().isOk()));

            login(student, temporary).andExpect(status().isOk());
        }

        @Test
        @DisplayName("is refused for a student who isn't in their classes, whose password keeps working")
        void otherStudent() throws Exception {
            User elsewhere = register("/api/auth/register/student", "pr-s2-");

            reset(elsewhere, teacher).andExpect(status().isForbidden()).andExpect(jsonPath("$.message").value(NOT_YOUR_STUDENT));

            login(elsewhere, ORIGINAL).andExpect(status().isOk());
        }

        @Test
        @DisplayName("is refused once the student has been removed from the class")
        void removedStudent() throws Exception {
            mockMvc.perform(delete("/api/classes/{c}/students/{s}", classroomId, student.getUserId()).with(as(teacher)))
                    .andExpect(status().isNoContent());

            reset(student, teacher).andExpect(status().isForbidden());
        }

        @Test
        @DisplayName("is refused for another teacher and for an admin")
        void staff() throws Exception {
            User otherTeacher = register("/api/auth/register/teacher", "pr-t2-");

            reset(otherTeacher, teacher).andExpect(status().isForbidden()).andExpect(jsonPath("$.message").value(NOT_YOUR_STUDENT));
            reset(admin, teacher).andExpect(status().isForbidden()).andExpect(jsonPath("$.message").value(NOT_YOUR_STUDENT));
        }

        @Test
        @DisplayName("gets the same refusal for an account that doesn't exist, so ids can't be probed")
        void missing() throws Exception {
            reset(Long.MAX_VALUE, teacher).andExpect(status().isForbidden()).andExpect(jsonPath("$.message").value(NOT_YOUR_STUDENT));
        }
    }

    @Nested
    @DisplayName("is refused")
    class Refused {

        @Test
        @DisplayName("for a student")
        void byStudent() throws Exception {
            User classmate = register("/api/auth/register/student", "pr-s3-");

            reset(classmate, student).andExpect(status().isForbidden());

            login(classmate, ORIGINAL).andExpect(status().isOk());
        }

        @Test
        @DisplayName("without a login")
        void signedOut() throws Exception {
            mockMvc.perform(post("/api/users/{id}/password-reset", student.getUserId())).andExpect(status().isForbidden());

            login(student, ORIGINAL).andExpect(status().isOk());
        }
    }

    @Nested
    @DisplayName("afterwards")
    class Afterwards {

        @Test
        @DisplayName("every session the account had has ended")
        void endsSessions() throws Exception {
            String before = tokenFor(student, ORIGINAL);
            probe(before).andExpect(status().isOk());

            reset(student, admin).andExpect(status().isOk());

            probe(before).andExpect(status().isForbidden());
        }

        @Test
        @DisplayName("a locked-out account can sign in with the temporary password at once")
        void liftsLockout() throws Exception {
            int attempts = 0;
            while (login(student, "wrong-guess").andReturn().getResponse().getStatus() != 429) {
                assertThat(++attempts).as("the account should lock").isLessThan(50);
            }

            String temporary = temporaryFrom(reset(student, teacher).andExpect(status().isOk()));

            login(student, temporary).andExpect(status().isOk());
        }

        @Test
        @DisplayName("choosing a new password ends the reset, and the temporary one stops working")
        void choosingNewPassword() throws Exception {
            String temporary = temporaryFrom(reset(student, teacher).andExpect(status().isOk()));
            String token = tokenFor(student, temporary);

            String body = mockMvc.perform(patch("/api/users/me/password").contentType(APPLICATION_JSON)
                            .content(json(Map.of("currentPassword", temporary, "newPassword", CHOSEN)))
                            .header("Authorization", "Bearer " + token))
                    .andExpect(status().isOk())
                    .andReturn().getResponse().getContentAsString();

            assertThat(temporaryClaim(JsonPath.read(body, "$.token"))).isFalse();
            assertThat(storedAsTemporary(student)).isFalse();
            assertThat(temporaryClaim(tokenFor(student, CHOSEN))).isFalse();
            login(student, temporary).andExpect(status().isUnauthorized());
        }

        @Test
        @DisplayName("a second reset replaces the first temporary password")
        void secondReset() throws Exception {
            String first = temporaryFrom(reset(student, admin).andExpect(status().isOk()));
            String second = temporaryFrom(reset(student, admin).andExpect(status().isOk()));

            assertThat(second).isNotEqualTo(first);
            login(student, first).andExpect(status().isUnauthorized());
            login(student, second).andExpect(status().isOk());
        }

        @Test
        @DisplayName("the log says who reset whom, and never the password")
        void auditLog() throws Exception {
            Logger logger = (Logger) LoggerFactory.getLogger(PasswordResetService.class);
            ListAppender<ILoggingEvent> appender = new ListAppender<>();
            appender.start();
            logger.addAppender(appender);
            String temporary;
            try {
                temporary = temporaryFrom(reset(student, teacher).andExpect(status().isOk()));
            } finally {
                logger.detachAppender(appender);
            }

            assertThat(appender.list).extracting(ILoggingEvent::getFormattedMessage)
                    .containsExactly("Password reset for user " + student.getUserId() + " (STUDENT) by user "
                            + teacher.getUserId() + " (TEACHER)")
                    .noneMatch(line -> line.contains(temporary));
        }
    }

    @Test
    @DisplayName("the old admin route, which took the new password in the URL, is gone")
    void oldUrlRouteIsGone() throws Exception {
        mockMvc.perform(patch("/api/users/{id}/password", student.getUserId())
                        .param("newPassword", "from-the-url").with(as(admin)))
                .andExpect(status().is4xxClientError());

        login(student, ORIGINAL).andExpect(status().isOk());
        login(student, "from-the-url").andExpect(status().isUnauthorized());
    }
}
