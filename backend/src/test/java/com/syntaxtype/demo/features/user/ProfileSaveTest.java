package com.syntaxtype.demo.features.user;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.syntaxtype.demo.core.enums.Role;
import com.syntaxtype.demo.core.security.CustomUserDetails;
import com.syntaxtype.demo.features.user.entity.Student;
import com.syntaxtype.demo.features.user.entity.Teacher;
import com.syntaxtype.demo.features.user.entity.User;
import com.syntaxtype.demo.features.user.repository.StudentRepository;
import com.syntaxtype.demo.features.user.repository.TeacherRepository;
import com.syntaxtype.demo.features.user.repository.UserRepository;
import com.syntaxtype.demo.support.TestAccounts;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import java.util.HashMap;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Saving the student and teacher details forms. Creating an account already
 * creates an empty profile row for it, and the row's key is the user id, so
 * saving the form has to fill that row in. From June 2026 the save tried to
 * insert a second row and failed with a 500, which left newer students without
 * a name or section in every export.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@DisplayName("Saving a profile")
class ProfileSaveTest {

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

    private Map<String, Object> account(String prefix) {
        String name = prefix + System.nanoTime();
        return Map.of("username", name, "email", name + "@example.invalid", "password", "Irrelevant-123");
    }

    private User registered(Map<String, Object> account) {
        return userRepository.findByUsername((String) account.get("username")).orElseThrow();
    }

    private String json(Object body) throws Exception {
        return objectMapper.writeValueAsString(body);
    }

    @Nested
    @DisplayName("Student details form")
    class StudentForm {

        /** A student signed up through the public registration endpoint, the way the app does it. */
        private User signUp() throws Exception {
            Map<String, Object> account = account("profile-s-");
            mockMvc.perform(post("/api/auth/register/student").contentType("application/json").content(json(account)))
                    .andExpect(status().isCreated());
            return registered(account);
        }

        private Map<String, Object> form(String first, String last, String section) {
            Map<String, Object> form = new HashMap<>();
            form.put("firstName", first);
            form.put("lastName", last);
            form.put("universityEmail", "student@example.invalid");
            form.put("course", "BSIT");
            form.put("yearLevel", "2");
            form.put("className", "IT 2");
            form.put("section", section);
            return form;
        }

        private ResultActions save(User student, Map<String, Object> form) throws Exception {
            return mockMvc.perform(post("/api/students").param("userId", student.getUserId().toString())
                    .contentType("application/json").content(json(form)).with(as(student)));
        }

        private Student row(User student) {
            return studentRepository.findByUser_UserId(student.getUserId()).orElseThrow();
        }

        @Test
        @DisplayName("fills in the empty profile registration made")
        void fillsTheRegistrationRow() throws Exception {
            User student = signUp();
            assertThat(row(student).getFirstName()).isEmpty();

            save(student, form("Ana", "Reyes", "BSIT-2A"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.firstName").value("Ana"))
                    .andExpect(jsonPath("$.section").value("BSIT-2A"));

            Student saved = row(student);
            assertThat(saved.getFirstName()).isEqualTo("Ana");
            assertThat(saved.getLastName()).isEqualTo("Reyes");
            assertThat(saved.getUniversityEmail()).isEqualTo("student@example.invalid");
            assertThat(saved.getCourse()).isEqualTo("BSIT");
            assertThat(saved.getYearLevel()).isEqualTo("2");
            assertThat(saved.getClassName()).isEqualTo("IT 2");
            assertThat(saved.getSection()).isEqualTo("BSIT-2A");

            // What the login page and route guard read to decide the profile is complete.
            mockMvc.perform(get("/api/students/user/" + student.getUserId()).with(as(student)))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.firstName").value("Ana"))
                    .andExpect(jsonPath("$.lastName").value("Reyes"))
                    .andExpect(jsonPath("$.section").value("BSIT-2A"));
        }

        @Test
        @DisplayName("saving again updates the same row")
        void savingAgainUpdates() throws Exception {
            User student = signUp();
            save(student, form("Ana", "Reyes", "BSIT-2A")).andExpect(status().isOk());
            save(student, form("Ana", "Reyes", "BSIT-2B")).andExpect(status().isOk());

            assertThat(row(student).getSection()).isEqualTo("BSIT-2B");
        }

        @Test
        @DisplayName("drops spaces around each value")
        void trims() throws Exception {
            User student = signUp();
            save(student, form("  Ana ", " Reyes", "BSIT-2A  ")).andExpect(status().isOk());

            Student saved = row(student);
            assertThat(saved.getFirstName()).isEqualTo("Ana");
            assertThat(saved.getLastName()).isEqualTo("Reyes");
            assertThat(saved.getSection()).isEqualTo("BSIT-2A");
        }

        @ParameterizedTest(name = "{0}")
        @CsvSource({
                "firstName, First name", "lastName, Last name", "universityEmail, University email",
                "course, Course", "yearLevel, Year level", "className, Class name", "section, Section"})
        @DisplayName("refuses a blank field and keeps what was saved")
        void refusesABlankField(String field, String label) throws Exception {
            User student = signUp();
            save(student, form("Ana", "Reyes", "BSIT-2A")).andExpect(status().isOk());

            Map<String, Object> blank = form("Ana", "Reyes", "BSIT-2A");
            blank.put(field, "   ");
            save(student, blank)
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.message").value(label + " is required."));

            Student kept = row(student);
            assertThat(kept.getFirstName()).isEqualTo("Ana");
            assertThat(kept.getUniversityEmail()).isEqualTo("student@example.invalid");
            assertThat(kept.getSection()).isEqualTo("BSIT-2A");
        }

        @Test
        @DisplayName("refuses an empty form with a 400, not a 500")
        void refusesAnEmptyForm() throws Exception {
            User student = signUp();
            save(student, Map.of())
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.message").value("First name is required."));
        }

        @Test
        @DisplayName("creates the row for an account that has none")
        void createsAMissingRow() throws Exception {
            User student = saveUser("profile-s-old-", Role.STUDENT);
            assertThat(studentRepository.findByUser_UserId(student.getUserId())).isEmpty();

            save(student, form("Ben", "Lim", "BSIT-2A")).andExpect(status().isOk());

            assertThat(row(student).getFirstName()).isEqualTo("Ben");
        }

        @Test
        @DisplayName("ignores a profile id sent in the form, so it can't overwrite another student")
        void ignoresAnIdInTheForm() throws Exception {
            User alice = signUp();
            User bob = signUp();
            save(bob, form("Bob", "Cruz", "BSIT-2B")).andExpect(status().isOk());

            Map<String, Object> hostile = form("Alice", "Tan", "BSIT-2A");
            hostile.put("studentId", bob.getUserId());
            save(alice, hostile).andExpect(status().isOk());

            assertThat(row(bob).getFirstName()).isEqualTo("Bob");
            assertThat(row(bob).getSection()).isEqualTo("BSIT-2B");
            assertThat(row(alice).getFirstName()).isEqualTo("Alice");
        }
    }

    @Nested
    @DisplayName("Teacher details form")
    class TeacherForm {

        /**
         * A teacher account made by an admin, the way the Manage Users page makes one.
         * The teacher has finished account setup, which comes before the details form.
         */
        private User createdByAdmin() throws Exception {
            User admin = saveUser("profile-a-", Role.ADMIN);
            Map<String, Object> account = account("profile-t-");
            mockMvc.perform(post("/api/auth/register/teacher").contentType("application/json").content(json(account))
                            .with(as(admin)))
                    .andExpect(status().isCreated());
            return TestAccounts.finishSetup(userRepository, registered(account));
        }

        private Map<String, Object> form() {
            Map<String, Object> form = new HashMap<>();
            form.put("firstName", "Myra");
            form.put("lastName", "Santos");
            form.put("institution", "Example University");
            form.put("subject", "Programming 1");
            return form;
        }

        private ResultActions save(User teacher, Map<String, Object> form) throws Exception {
            return mockMvc.perform(post("/api/teachers").param("userId", teacher.getUserId().toString())
                    .contentType("application/json").content(json(form)).with(as(teacher)));
        }

        private Teacher row(User teacher) {
            return teacherRepository.findByUser_UserId(teacher.getUserId()).orElseThrow();
        }

        @Test
        @DisplayName("fills in the empty profile account creation made")
        void fillsTheAccountRow() throws Exception {
            User teacher = createdByAdmin();
            assertThat(row(teacher).getFirstName()).isEmpty();

            Map<String, Object> form = form();
            form.put("firstName", " Myra ");
            save(teacher, form)
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.firstName").value("Myra"));

            Teacher saved = row(teacher);
            assertThat(saved.getFirstName()).isEqualTo("Myra");
            assertThat(saved.getLastName()).isEqualTo("Santos");
            assertThat(saved.getInstitution()).isEqualTo("Example University");
            assertThat(saved.getSubject()).isEqualTo("Programming 1");
        }

        @ParameterizedTest(name = "{0}")
        @CsvSource({"firstName, First name", "lastName, Last name", "institution, Institution", "subject, Subject"})
        @DisplayName("refuses a blank field")
        void refusesABlankField(String field, String label) throws Exception {
            User teacher = createdByAdmin();
            Map<String, Object> blank = form();
            blank.put(field, "");
            save(teacher, blank)
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.message").value(label + " is required."));

            assertThat(row(teacher).getFirstName()).isEmpty();
        }
    }
}
