package com.syntaxtype.demo.features.user;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jayway.jsonpath.JsonPath;
import com.syntaxtype.demo.core.enums.Role;
import com.syntaxtype.demo.features.user.entity.User;
import com.syntaxtype.demo.features.user.repository.UserRepository;
import com.syntaxtype.demo.support.TestAccounts;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.ResultMatcher;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.util.HashMap;
import java.util.Map;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.params.provider.Arguments.arguments;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Until an account with a temporary password chooses its own, the server lets it
 * do only that: Change password, or account setup for a new teacher. It can also
 * read its own profile, which the app needs to know which of the two to show.
 *
 * Every account here signs in through /api/auth/login, so the token goes through
 * JwtAuthFilter, the URL rules and the access-denied handler as in production.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@DisplayName("An account with a temporary password")
class TemporaryPasswordGateTest {

    private static final String PASSWORD = "first-pass-12";
    private static final String CHOSEN = "chosen-pass-34";
    private static final String CHOOSE_FIRST = "Choose a new password to continue.";
    private static final String SETUP = "/api/users/update-temp-teacher/{id}";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    private User account(Role role) {
        User u = new User();
        u.setUsername("gate-" + role.name().toLowerCase() + "-" + System.nanoTime());
        u.setEmail(u.getUsername() + "@example.invalid");
        u.setPassword(passwordEncoder.encode(PASSWORD));
        u.setUserRole(role);
        return u;
    }

    /** As after a password reset: PASSWORD is the temporary one. */
    private User temporary(Role role) {
        User u = account(role);
        u.setTempPassword(true);
        return userRepository.save(u);
    }

    /** As an admin creates one: every new teacher starts on a temporary password. */
    private User newTeacher() {
        User teacher = userRepository.save(account(Role.TEACHER));
        assertThat(teacher.isTempPassword()).as("new teachers start on a temporary password").isTrue();
        return teacher;
    }

    private User withOwnPassword(Role role) {
        return TestAccounts.save(userRepository, account(role));
    }

    private String json(Object body) throws Exception {
        return objectMapper.writeValueAsString(body);
    }

    private ResultActions login(User account, String password) throws Exception {
        return mockMvc.perform(post("/api/auth/login").contentType(APPLICATION_JSON)
                .content(json(Map.of("email", account.getEmail(), "password", password))));
    }

    private String signIn(User account) throws Exception {
        String body = login(account, PASSWORD).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return JsonPath.read(body, "$.token");
    }

    private ResultActions call(MockHttpServletRequestBuilder request, String token) throws Exception {
        return mockMvc.perform(request.header("Authorization", "Bearer " + token));
    }

    private ResultActions setUp(User teacher, Map<String, Object> body, String token) throws Exception {
        return call(put(SETUP, teacher.getUserId()).contentType(APPLICATION_JSON).content(json(body)), token);
    }

    private ResultActions createClass(String token) throws Exception {
        return call(post("/api/classes").contentType(APPLICATION_JSON)
                .content(json(Map.of("name", "Section A", "description", ""))), token);
    }

    private static ResultMatcher refusedUntilChosen() {
        return result -> {
            status().isForbidden().match(result);
            content().contentTypeCompatibleWith(APPLICATION_JSON).match(result);
            jsonPath("$.message").value(CHOOSE_FIRST).match(result);
        };
    }

    private static ResultMatcher notRefused() {
        return result -> assertThat(result.getResponse().getStatus()).as("status").isNotEqualTo(403);
    }

    private User stored(User account) {
        return userRepository.findByUserId(account.getUserId()).orElseThrow();
    }

    static Stream<Arguments> weakSetups() {
        return Stream.of(
                arguments("no password", Map.of(), "New password is required."),
                arguments("an empty password", Map.of("password", ""), "New password is required."),
                arguments("7 characters", Map.of("password", "seven-7"), "New password must be at least 8 characters."),
                arguments("more than 72 bytes", Map.of("password", "x".repeat(73)), "New password must be at most 72 bytes."),
                arguments("the temporary password again", Map.of("password", PASSWORD),
                        "New password must be different from the current one."));
    }

    @Nested
    @DisplayName("after a password reset")
    class AfterAReset {

        @ParameterizedTest(name = "{0}")
        @EnumSource(value = Role.class, names = {"STUDENT", "TEACHER", "ADMIN"})
        @DisplayName("is refused the rest of the API and told why")
        void refusedTheRest(Role role) throws Exception {
            String token = signIn(temporary(role));

            call(get("/api/scores/me"), token).andExpect(refusedUntilChosen());
        }

        @Test
        @DisplayName("stays signed in: its token is still accepted")
        void staysSignedIn() throws Exception {
            String token = signIn(temporary(Role.STUDENT));

            call(get("/api/health"), token).andExpect(status().isOk());
        }

        @Test
        @DisplayName("reads its own profile and no one else's")
        void readsOwnProfileOnly() throws Exception {
            User student = temporary(Role.STUDENT);
            User classmate = withOwnPassword(Role.STUDENT);
            User teacher = withOwnPassword(Role.TEACHER);
            String token = signIn(student);

            call(get("/api/students/user/{id}", student.getUserId()), token).andExpect(notRefused());
            call(get("/api/students/user/{id}", classmate.getUserId()), token).andExpect(refusedUntilChosen());
            call(get("/api/teachers/user/{id}", teacher.getUserId()), token).andExpect(refusedUntilChosen());
        }

        @Test
        @DisplayName("can still sign in and see public pages, even sending its token along")
        void publicPagesStayOpen() throws Exception {
            User student = temporary(Role.STUDENT);
            String token = signIn(student);

            mockMvc.perform(post("/api/auth/login").header("Authorization", "Bearer " + token)
                            .contentType(APPLICATION_JSON)
                            .content(json(Map.of("email", student.getEmail(), "password", PASSWORD))))
                    .andExpect(status().isOk());
            call(get("/api/leaderboards/global"), token).andExpect(status().isOk());
        }

        @Test
        @DisplayName("choosing a new password lifts it and ends the temporary session")
        void choosingLiftsIt() throws Exception {
            String temporaryToken = signIn(temporary(Role.STUDENT));

            String body = call(patch("/api/users/me/password").contentType(APPLICATION_JSON)
                            .content(json(Map.of("currentPassword", PASSWORD, "newPassword", CHOSEN))), temporaryToken)
                    .andExpect(status().isOk())
                    .andReturn().getResponse().getContentAsString();
            String token = JsonPath.read(body, "$.token");

            call(get("/api/scores/me"), token).andExpect(status().isOk());
            call(get("/api/health"), temporaryToken).andExpect(status().isForbidden());
        }

        @Test
        @DisplayName("a student can't skip choosing through teacher account setup")
        void studentCantUseSetup() throws Exception {
            User student = temporary(Role.STUDENT);

            setUp(student, Map.of("password", CHOSEN), signIn(student)).andExpect(status().isForbidden());

            assertThat(stored(student).isTempPassword()).isTrue();
        }

        @Test
        @DisplayName("is read from the account, not the token, so an older token can't skip it")
        void readFromTheAccount() throws Exception {
            User student = withOwnPassword(Role.STUDENT);
            String token = signIn(student);
            student.setTempPassword(true);
            userRepository.save(student);

            call(get("/api/scores/me"), token).andExpect(refusedUntilChosen());
        }
    }

    @Nested
    @DisplayName("as a new teacher")
    class AsANewTeacher {

        @Test
        @DisplayName("is refused teacher work until setup is done, but reads its own profile")
        void refusedUntilSetUp() throws Exception {
            User teacher = newTeacher();
            String token = signIn(teacher);

            createClass(token).andExpect(refusedUntilChosen());
            call(get("/api/students"), token).andExpect(refusedUntilChosen());
            call(get("/api/teachers/user/{id}", teacher.getUserId()), token).andExpect(notRefused());
        }

        @ParameterizedTest(name = "{0}")
        @MethodSource("com.syntaxtype.demo.features.user.TemporaryPasswordGateTest#weakSetups")
        @DisplayName("setup refuses a missing or weak password and changes nothing")
        void setupNeedsANewPassword(String what, Map<String, Object> password, String message) throws Exception {
            User teacher = newTeacher();
            Map<String, Object> body = new HashMap<>(password);
            body.put("username", "gate-renamed-" + System.nanoTime());

            setUp(teacher, body, signIn(teacher))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.message").value(message));

            User after = stored(teacher);
            assertThat(after.isTempPassword()).as("still temporary").isTrue();
            assertThat(after.getUsername()).as("username").isEqualTo(teacher.getUsername());
            login(teacher, PASSWORD).andExpect(status().isOk());
        }

        @Test
        @DisplayName("setup is only for its own account")
        void setupOwnAccountOnly() throws Exception {
            User teacher = newTeacher();
            User other = newTeacher();

            setUp(other, Map.of("password", CHOSEN), signIn(teacher)).andExpect(refusedUntilChosen());

            assertThat(stored(other).isTempPassword()).isTrue();
        }

        @Test
        @DisplayName("finishing setup lifts it and ends the temporary session")
        void setupFinishes() throws Exception {
            User teacher = newTeacher();
            String temporaryToken = signIn(teacher);
            String username = "gate-done-" + System.nanoTime();

            String body = setUp(teacher, Map.of("username", username, "password", CHOSEN), temporaryToken)
                    .andExpect(status().isOk())
                    .andReturn().getResponse().getContentAsString();
            String token = JsonPath.read(body, "$.token");

            createClass(token).andExpect(status().isOk());
            call(get("/api/health"), temporaryToken).andExpect(status().isForbidden());
            login(teacher, CHOSEN).andExpect(status().isOk());
            assertThat(stored(teacher).getUsername()).isEqualTo(username);
        }

        @Test
        @DisplayName("finishing setup ends older sessions even when the username stays the same")
        void setupEndsOlderSessions() throws Exception {
            User teacher = newTeacher();
            String temporaryToken = signIn(teacher);

            setUp(teacher, Map.of("username", teacher.getUsername(), "password", CHOSEN), temporaryToken)
                    .andExpect(status().isOk());

            // The token still names an account that exists, so only the password
            // version can refuse it.
            call(get("/api/health"), temporaryToken).andExpect(status().isForbidden());
        }
    }

    @Nested
    @DisplayName("once it has chosen its own")
    class OnceChosen {

        @Test
        @DisplayName("uses the API as before")
        void usesTheApi() throws Exception {
            call(get("/api/scores/me"), signIn(withOwnPassword(Role.STUDENT))).andExpect(status().isOk());
            createClass(signIn(withOwnPassword(Role.TEACHER))).andExpect(status().isOk());
        }

        @Test
        @DisplayName("is refused as before, without the temporary-password message")
        void refusedAsBefore() throws Exception {
            String body = call(get("/api/users"), signIn(withOwnPassword(Role.STUDENT)))
                    .andExpect(status().isForbidden())
                    .andReturn().getResponse().getContentAsString();

            assertThat(body).doesNotContain(CHOOSE_FIRST);
        }
    }

    @Test
    @DisplayName("A caller who isn't signed in is still refused")
    void signedOutStillRefused() throws Exception {
        // The URL rules now ask whether the password was chosen, not just whether
        // someone is signed in, and that must still mean signed in. Galaxy challenges
        // have no role check of their own, so the URL rules are all that refuses here.
        mockMvc.perform(get("/api/challenges/galaxy")).andExpect(status().isForbidden());
        call(get("/api/challenges/galaxy"), signIn(withOwnPassword(Role.STUDENT))).andExpect(status().isOk());
    }
}
