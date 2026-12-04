package com.syntaxtype.demo.features.lesson;

import com.syntaxtype.demo.core.enums.Role;
import com.syntaxtype.demo.core.security.CustomUserDetails;
import com.syntaxtype.demo.features.lesson.entity.Score;
import com.syntaxtype.demo.features.lesson.repository.DrillAttemptRepository;
import com.syntaxtype.demo.features.lesson.repository.ScoreRepository;
import com.syntaxtype.demo.features.lesson.service.StudySessionRules;
import com.syntaxtype.demo.features.user.entity.User;
import com.syntaxtype.demo.features.user.repository.UserRepository;
import com.syntaxtype.demo.support.StudyProgress;
import com.syntaxtype.demo.support.TestAccounts;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import java.util.Arrays;
import java.util.List;

import static com.syntaxtype.demo.features.lesson.controller.ScoreController.acceptedTestSet;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Fixed Pre-Test/Post-Test question sets.
 *
 * Each test session records which set it used, so cohorts that played
 * different sets stay apart in the exports. The label is study data, so these
 * tests pin where it is kept, where it is dropped, and that a bad label never
 * costs a student their one attempt.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@DisplayName("Test set recording")
class TestSetRecordingTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private ScoreRepository scoreRepository;

    @Autowired
    private DrillAttemptRepository drillAttemptRepository;

    private User student;
    private User teacher;

    @BeforeEach
    void createUsers() {
        drillAttemptRepository.deleteAll();
        scoreRepository.deleteAll();
        student = saveUser("set-student-", Role.STUDENT);
        teacher = saveUser("set-teacher-", Role.TEACHER);
    }

    private User saveUser(String prefix, Role role) {
        User u = new User();
        u.setUsername(prefix + System.nanoTime());
        u.setEmail(u.getUsername() + "@example.invalid");
        u.setPassword("irrelevant");
        u.setUserRole(role);
        return TestAccounts.save(userRepository, u);
    }

    private RequestPostProcessor as(User user) {
        CustomUserDetails principal = new CustomUserDetails(user);
        return authentication(
                new UsernamePasswordAuthenticationToken(principal, "n/a", principal.getAuthorities()));
    }

    private void submit(String game, String mode, String testSetJson) throws Exception {
        String body = """
                {"score": 100, "accuracy": 75, "wpm": 0, "modeType": "%s", "timeSpent": 30,
                 "correctCount": 3, "totalCount": 4, "errorCount": 1, "testSet": %s,
                 "drills": [{"itemId":"T2-01","cleared":true,"timeMs":2000}]}
                """.formatted(mode, testSetJson);
        mockMvc.perform(post("/api/scores/" + game)
                        .contentType("application/json").content(body)
                        .with(as(student)))
                .andExpect(status().isOk());
    }

    /** The set label of the one session saved in this mode. */
    private String testSetOf(String mode) {
        List<Score> scores = scoreRepository.findAll().stream()
                .filter(s -> mode.equals(s.getModeType()))
                .toList();
        assertThat(scores).hasSize(1);
        return scores.get(0).getTestSet();
    }

    @Test
    @DisplayName("a Pre-Test keeps its set label")
    void preTestKeepsLabel() throws Exception {
        submit("SYNTAX_SAVER", "PRE_TEST", "\"sniper-1a2b3c4d\"");
        assertThat(testSetOf("PRE_TEST")).isEqualTo("sniper-1a2b3c4d");
    }

    @Test
    @DisplayName("a Post-Test keeps its set label")
    void postTestKeepsLabel() throws Exception {
        StudyProgress.readyForPostTest(scoreRepository, student, "CODE_CHALLENGES");
        submit("CODE_CHALLENGES", "POST_TEST", "\"translation-0f0f0f0f\"");
        assertThat(testSetOf("POST_TEST")).isEqualTo("translation-0f0f0f0f");
    }

    @Test
    @DisplayName("Practice never carries a set label")
    void practiceDropsLabel() throws Exception {
        StudyProgress.preTestTaken(scoreRepository, student, "FALLING_WORDS");
        submit("FALLING_WORDS", "PRACTICE", "\"falling-12345678\"");
        assertThat(testSetOf("PRACTICE")).isNull();
    }

    @Test
    @DisplayName("a malformed label is dropped, and the session is still saved")
    void malformedLabelIsDroppedNotRejected() throws Exception {
        // A leading "=" would run as a formula when the CSV opens in a spreadsheet.
        submit("SYNTAX_SAVER", "PRE_TEST", "\"=HYPERLINK(\\\"x\\\")\"");
        assertThat(testSetOf("PRE_TEST")).isNull();
    }

    @Test
    @DisplayName("a session without a label still saves, as before")
    void missingLabelIsFine() throws Exception {
        submit("SYNTAX_SAVER", "PRE_TEST", "null");
        assertThat(testSetOf("PRE_TEST")).isNull();
    }

    @Test
    @DisplayName("progress.csv shows each student's Pre and Post set")
    void progressCsvShowsSets() throws Exception {
        submit("SYNTAX_SAVER", "PRE_TEST", "\"sniper-1a2b3c4d\"");
        StudyProgress.practised(scoreRepository, student, "SYNTAX_SAVER", StudySessionRules.REQUIRED_PRACTICE_ROUNDS);
        submit("SYNTAX_SAVER", "POST_TEST", "\"sniper-1a2b3c4d\"");

        String csv = mockMvc.perform(get("/api/analytics/progress.csv").with(as(teacher)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        // Scores are cleared before each test, so the only row is this student's.
        String[] lines = csv.split("\n");
        List<String> header = Arrays.asList(lines[0].split(","));
        assertThat(header).endsWith("Pre Test Set", "Post Test Set");
        assertThat(lines).hasSize(2);

        String[] cells = lines[1].split(",", -1);
        assertThat(cells[header.indexOf("Pre Test Set")]).isEqualTo("sniper-1a2b3c4d");
        assertThat(cells[header.indexOf("Post Test Set")]).isEqualTo("sniper-1a2b3c4d");
    }

    @Test
    @DisplayName("drills.csv shows the set on every drill row")
    void drillsCsvShowsSet() throws Exception {
        submit("SYNTAX_SAVER", "PRE_TEST", "\"sniper-1a2b3c4d\"");

        String csv = mockMvc.perform(get("/api/analytics/drills.csv").with(as(teacher)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        String[] lines = csv.split("\n");
        List<String> header = Arrays.asList(lines[0].split(","));
        assertThat(header).last().isEqualTo("Test Set");
        assertThat(lines).hasSize(2);
        String[] cells = lines[1].split(",", -1);
        assertThat(cells[header.indexOf("Test Set")]).isEqualTo("sniper-1a2b3c4d");
    }

    @Test
    @DisplayName("the label rule: test modes only, lowercase, starting with a letter")
    void labelRule() {
        assertThat(acceptedTestSet("PRE_TEST", "falling-abc")).isEqualTo("falling-abc");
        assertThat(acceptedTestSet("PRE_TEST", "-abc")).isNull();
        assertThat(acceptedTestSet("PRE_TEST", "Sniper-ABC")).isNull();
        assertThat(acceptedTestSet("PRE_TEST", "a".repeat(65))).isNull();
        assertThat(acceptedTestSet(null, "sniper-abc")).isNull();
    }
}
