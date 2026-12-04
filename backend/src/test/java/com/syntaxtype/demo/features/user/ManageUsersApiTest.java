package com.syntaxtype.demo.features.user;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.syntaxtype.demo.core.enums.Role;
import com.syntaxtype.demo.core.security.CustomUserDetails;
import com.syntaxtype.demo.features.classroom.repository.ClassEnrollmentRepository;
import com.syntaxtype.demo.features.classroom.repository.ClassroomRepository;
import com.syntaxtype.demo.features.lesson.entity.Score;
import com.syntaxtype.demo.features.lesson.repository.ScoreRepository;
import com.syntaxtype.demo.features.user.entity.User;
import com.syntaxtype.demo.features.user.repository.StudentRepository;
import com.syntaxtype.demo.features.user.repository.TeacherRepository;
import com.syntaxtype.demo.features.user.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * The endpoints behind Admin → Manage Users. Until this page was fixed its
 * requests never reached the backend in production, so deleting an account
 * from it is new there. Game sessions are the study's data, so an account that
 * has any is never deleted.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@DisplayName("Manage Users")
class ManageUsersApiTest {

    private static final String SELF = "You can't delete the account you're signed in with.";
    private static final String HAS_SESSIONS =
            "This account has saved game sessions, so deleting it would delete study data.";
    private static final String HAS_DATA =
            "This account still has saved data, such as a class, so it can't be deleted.";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private StudentRepository studentRepository;

    @Autowired
    private TeacherRepository teacherRepository;

    @Autowired
    private ScoreRepository scoreRepository;

    @Autowired
    private ClassroomRepository classroomRepository;

    @Autowired
    private ClassEnrollmentRepository enrollmentRepository;

    private User admin;

    @BeforeEach
    void signInAsAdmin() {
        admin = saveUser("mu-admin-", Role.ADMIN);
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
        u.setPassword("irrelevant");
        u.setUserRole(role);
        return userRepository.save(u);
    }

    private String json(Object body) throws Exception {
        return objectMapper.writeValueAsString(body);
    }

    /** Registered the way the app does it, so the account gets its empty profile row. */
    private User register(String path, String prefix) throws Exception {
        String name = prefix + System.nanoTime();
        Map<String, Object> account =
                Map.of("username", name, "email", name + "@example.invalid", "password", "Irrelevant-123");
        mockMvc.perform(post(path).contentType("application/json").content(json(account)).with(as(admin)))
                .andExpect(status().isCreated());
        return userRepository.findByUsername(name).orElseThrow();
    }

    private User registerStudent() throws Exception {
        return register("/api/auth/register/student", "mu-s-");
    }

    private User registerTeacher() throws Exception {
        return register("/api/auth/register/teacher", "mu-t-");
    }

    private ResultActions deleteAccount(User target, User caller) throws Exception {
        return mockMvc.perform(delete("/api/users/{id}", target.getUserId()).with(as(caller)));
    }

    private Score saveSession(User user) {
        Score s = new Score();
        s.setUser(user);
        s.setChallengeType("SYNTAX_SNIPER");
        s.setModeType("PRE_TEST");
        s.setSubmittedAt(LocalDateTime.now());
        s.setScore(120);
        s.setAccuracy(80);
        s.setWpm(30);
        s.setTimeInSeconds(60);
        return scoreRepository.save(s);
    }

    private Map<String, Object> createClass(User teacher) throws Exception {
        String body = mockMvc.perform(post("/api/classes").contentType("application/json")
                        .content(json(Map.of("name", "Section A", "description", "")))
                        .with(as(teacher)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readValue(body, new TypeReference<>() {});
    }

    private List<Map<String, Object>> list(String path) throws Exception {
        String body = mockMvc.perform(get(path).with(as(admin)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readValue(body, new TypeReference<>() {});
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> nestedUser(Map<String, Object> profile) {
        return (Map<String, Object>) profile.get("user");
    }

    private static Map<String, Object> userRow(List<Map<String, Object>> users, User user) {
        return users.stream().filter(u -> user.getUsername().equals(u.get("username"))).findFirst().orElseThrow();
    }

    private static Map<String, Object> profileRow(List<Map<String, Object>> profiles, User user) {
        return profiles.stream()
                .filter(p -> nestedUser(p) != null && user.getUsername().equals(nestedUser(p).get("username")))
                .findFirst().orElseThrow();
    }

    @Nested
    @DisplayName("Deleting an account")
    class Deleting {

        @Test
        @DisplayName("removes a new student and their empty profile")
        void removesStudent() throws Exception {
            User student = registerStudent();
            assertThat(studentRepository.existsById(student.getUserId())).isTrue();

            deleteAccount(student, admin).andExpect(status().isNoContent());

            assertThat(userRepository.existsById(student.getUserId())).isFalse();
            assertThat(studentRepository.existsById(student.getUserId())).isFalse();
        }

        @Test
        @DisplayName("removes a new teacher and their empty profile")
        void removesTeacher() throws Exception {
            User teacher = registerTeacher();
            assertThat(teacherRepository.existsById(teacher.getUserId())).isTrue();

            deleteAccount(teacher, admin).andExpect(status().isNoContent());

            assertThat(userRepository.existsById(teacher.getUserId())).isFalse();
            assertThat(teacherRepository.existsById(teacher.getUserId())).isFalse();
        }

        @Test
        @DisplayName("removes another admin, who has no profile row")
        void removesOtherAdmin() throws Exception {
            User other = saveUser("mu-admin2-", Role.ADMIN);

            deleteAccount(other, admin).andExpect(status().isNoContent());

            assertThat(userRepository.existsById(other.getUserId())).isFalse();
        }

        @Test
        @DisplayName("refuses the admin's own account, so they can't lock themselves out")
        void refusesOwnAccount() throws Exception {
            deleteAccount(admin, admin)
                    .andExpect(status().isConflict())
                    .andExpect(jsonPath("$.message").value(SELF));

            assertThat(userRepository.existsById(admin.getUserId())).isTrue();
        }

        @Test
        @DisplayName("refuses an account with saved game sessions and keeps all of it")
        void refusesAccountWithSessions() throws Exception {
            User student = registerStudent();
            Score session = saveSession(student);

            deleteAccount(student, admin)
                    .andExpect(status().isConflict())
                    .andExpect(jsonPath("$.message").value(HAS_SESSIONS));

            assertThat(userRepository.existsById(student.getUserId())).isTrue();
            assertThat(studentRepository.existsById(student.getUserId())).isTrue();
            assertThat(scoreRepository.existsById(session.getId())).isTrue();
        }

        @Test
        @DisplayName("refuses an admin's own sessions too, before anything else is checked")
        void refusesOwnAccountEvenWithSessions() throws Exception {
            saveSession(admin);

            deleteAccount(admin, admin)
                    .andExpect(status().isConflict())
                    .andExpect(jsonPath("$.message").value(SELF));
        }

        @Test
        @DisplayName("refuses a teacher who has a class, and keeps the class")
        void refusesTeacherWithClass() throws Exception {
            User teacher = registerTeacher();
            Long classroomId = ((Number) createClass(teacher).get("classroomId")).longValue();

            deleteAccount(teacher, admin)
                    .andExpect(status().isConflict())
                    .andExpect(jsonPath("$.message").value(HAS_DATA));

            assertThat(userRepository.existsById(teacher.getUserId())).isTrue();
            assertThat(teacherRepository.existsById(teacher.getUserId())).isTrue();
            assertThat(classroomRepository.existsById(classroomId)).isTrue();
        }

        @Test
        @DisplayName("refuses a student who joined a class, and keeps the enrollment")
        void refusesEnrolledStudent() throws Exception {
            Map<String, Object> classroom = createClass(registerTeacher());
            Long classroomId = ((Number) classroom.get("classroomId")).longValue();
            User student = registerStudent();
            mockMvc.perform(post("/api/classes/join").contentType("application/json")
                            .content(json(Map.of("classCode", classroom.get("classCode"))))
                            .with(as(student)))
                    .andExpect(status().isOk());

            deleteAccount(student, admin)
                    .andExpect(status().isConflict())
                    .andExpect(jsonPath("$.message").value(HAS_DATA));

            assertThat(userRepository.existsById(student.getUserId())).isTrue();
            assertThat(enrollmentRepository
                    .findByClassroom_ClassroomIdAndStudent_StudentId(classroomId, student.getUserId()))
                    .isPresent();
        }

        @Test
        @DisplayName("answers 404 for an account that doesn't exist")
        void missingAccount() throws Exception {
            mockMvc.perform(delete("/api/users/{id}", Long.MAX_VALUE).with(as(admin)))
                    .andExpect(status().isNotFound())
                    .andExpect(jsonPath("$.message").value("User not found."));
        }

        @ParameterizedTest(name = "a {0} can't delete accounts")
        @EnumSource(value = Role.class, names = {"STUDENT", "TEACHER"})
        void onlyAdmins(Role role) throws Exception {
            User student = registerStudent();

            deleteAccount(student, saveUser("mu-caller-", role)).andExpect(status().isForbidden());

            assertThat(userRepository.existsById(student.getUserId())).isTrue();
        }
    }

    @Nested
    @DisplayName("Listing accounts")
    class Listing {

        /** The page reads this flag by name; it was reading isTempPassword and always showed "No". */
        @Test
        @DisplayName("sends the temporary-password flag as tempPassword, and never a password")
        void tempPasswordField() throws Exception {
            User teacher = registerTeacher();
            User student = registerStudent();

            List<Map<String, Object>> users = list("/api/users");
            assertThat(userRow(users, teacher))
                    .containsEntry("tempPassword", true)
                    .doesNotContainKey("isTempPassword");
            assertThat(userRow(users, teacher).get("password")).isNull();
            assertThat(userRow(users, student)).containsEntry("tempPassword", false);

            assertThat(nestedUser(profileRow(list("/api/teachers"), teacher))).containsEntry("tempPassword", true);
            assertThat(nestedUser(profileRow(list("/api/students"), student))).containsEntry("tempPassword", false);
        }
    }
}
