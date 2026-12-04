package com.syntaxtype.demo.features.lesson;

import com.syntaxtype.demo.core.enums.Category;
import com.syntaxtype.demo.core.enums.Role;
import com.syntaxtype.demo.core.security.CustomUserDetails;
import com.syntaxtype.demo.features.lesson.entity.BugMisses;
import com.syntaxtype.demo.features.lesson.entity.Score;
import com.syntaxtype.demo.features.lesson.repository.DrillAttemptRepository;
import com.syntaxtype.demo.features.lesson.repository.ScoreRepository;
import com.syntaxtype.demo.features.lesson.service.StudySessionRules;
import com.syntaxtype.demo.features.statistics.entity.Leaderboard;
import com.syntaxtype.demo.features.statistics.repository.LeaderboardRepository;
import com.syntaxtype.demo.features.user.entity.User;
import com.syntaxtype.demo.features.user.repository.UserRepository;
import com.syntaxtype.demo.support.StudyProgress;
import com.syntaxtype.demo.support.TestAccounts;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Bug Smasher's own score category (SRS v3.0 T1.1 step 6, T6.2 items 4 and 7).
 *
 * Bug Smasher sessions are saved as BUG_SMASHER with their missed bugs by
 * error category, while their leaderboard bests stay on the FALLING_WORDS
 * board. These tests pin both halves, and that a production database whose
 * leaderboards.category CHECK constraint predates BUG_SMASHER still saves the
 * student's test.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@DisplayName("Bug Smasher category")
class BugSmasherCategoryTest {

    private static final String STALE_CHECK = "stale_category_check";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private ScoreRepository scoreRepository;

    @Autowired
    private DrillAttemptRepository drillAttemptRepository;

    @Autowired
    private LeaderboardRepository leaderboardRepository;

    @Autowired
    private JdbcTemplate jdbc;

    private User student;
    private User teacher;

    @BeforeEach
    void createUsers() {
        drillAttemptRepository.deleteAll();
        scoreRepository.deleteAll();
        leaderboardRepository.deleteAll();
        student = saveUser("bug-student-", Role.STUDENT);
        teacher = saveUser("bug-teacher-", Role.TEACHER);
    }

    @AfterEach
    void dropStaleCheck() {
        jdbc.execute("ALTER TABLE leaderboards DROP CONSTRAINT IF EXISTS " + STALE_CHECK);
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

    private void submit(String category, String mode, String bugMissesJson) throws Exception {
        String body = """
                {"score": 300, "accuracy": 90, "wpm": 30, "modeType": "%s", "timeSpent": 60,
                 "correctCount": 20, "totalCount": 26, "errorCount": 6, "bugMisses": %s}
                """.formatted(mode, bugMissesJson);
        mockMvc.perform(post("/api/scores/" + category)
                        .contentType("application/json").content(body)
                        .with(as(student)))
                .andExpect(status().isOk());
    }

    private Score onlyScore() {
        List<Score> scores = scoreRepository.findAll();
        assertThat(scores).hasSize(1);
        return scores.get(0);
    }

    @Test
    @DisplayName("a Bug Smasher session is saved as BUG_SMASHER with its misses by category")
    void savedUnderItsOwnCategory() throws Exception {
        submit("BUG_SMASHER", "PRE_TEST", """
                {"missing-terminator": 2, "mismatched-delimiter": 0, "incorrect-keyword": 1,
                 "malformed-declaration": 0, "wrong-operator": 1, "other": 1}""");

        Score s = onlyScore();
        assertThat(s.getChallengeType()).isEqualTo("BUG_SMASHER");
        BugMisses m = s.getBugMisses();
        assertThat(m).isNotNull();
        assertThat(m.getMissingTerminator()).isEqualTo(2);
        assertThat(m.getMismatchedDelimiter()).isZero();
        assertThat(m.getIncorrectKeyword()).isEqualTo(1);
        assertThat(m.getMalformedDeclaration()).isZero();
        assertThat(m.getWrongOperator()).isEqualTo(1);
        assertThat(m.getOther()).isEqualTo(1);
    }

    @Test
    @DisplayName("its leaderboard best goes on the FALLING_WORDS board, not a new one")
    void bestStaysOnFallingBoard() throws Exception {
        submit("BUG_SMASHER", "PRE_TEST", "{}");

        assertThat(leaderboardRepository.findByUserAndCategory(student, Category.FALLING_WORDS)).isPresent();
        assertThat(leaderboardRepository.findByCategory(Category.BUG_SMASHER)).isEmpty();

        String board = mockMvc.perform(get("/api/leaderboards/game/BUG_SMASHER").with(as(student)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertThat(board).contains(student.getUsername());
    }

    @Test
    @DisplayName("a leaderboards CHECK constraint from before BUG_SMASHER cannot cost a student the test")
    void staleCategoryCheckDoesNotLoseTheTest() throws Exception {
        String before = Arrays.stream(Category.values())
                .filter(c -> c != Category.BUG_SMASHER)
                .map(c -> "'" + c.name() + "'")
                .collect(Collectors.joining(","));
        jdbc.execute("ALTER TABLE leaderboards ADD CONSTRAINT " + STALE_CHECK
                + " CHECK (category IN (" + before + "))");

        // The trap is armed: this constraint rejects a BUG_SMASHER board row.
        Leaderboard row = Leaderboard.builder().user(student).category(Category.BUG_SMASHER)
                .wordsPerMinute(1).accuracy(1).score(1).totalTimeSpent(0).build();
        assertThatThrownBy(() -> leaderboardRepository.saveAndFlush(row))
                .isInstanceOf(DataIntegrityViolationException.class);

        submit("BUG_SMASHER", "PRE_TEST", "{\"missing-terminator\": 1}");

        assertThat(onlyScore().getChallengeType()).isEqualTo("BUG_SMASHER");
        assertThat(leaderboardRepository.findByUserAndCategory(student, Category.FALLING_WORDS)).isPresent();
    }

    @Test
    @DisplayName("other games never store bug misses")
    void otherGamesStoreNone() throws Exception {
        submit("SYNTAX_SAVER", "PRE_TEST", "{\"missing-terminator\": 3}");
        assertThat(onlyScore().getBugMisses()).isNull();
    }

    @Test
    @DisplayName("a Bug Smasher session that sends no breakdown stores null, not zeros")
    void missingBreakdownIsNull() throws Exception {
        StudyProgress.preTestTaken(scoreRepository, student, "BUG_SMASHER");
        submit("BUG_SMASHER", "PRACTICE", "null");

        Score practice = scoreRepository.findAll().stream()
                .filter(s -> "PRACTICE".equals(s.getModeType()))
                .findFirst().orElseThrow();
        assertThat(practice.getBugMisses()).isNull();
    }

    @Test
    @DisplayName("progress.csv joins a FALLING_WORDS Pre-Test and a BUG_SMASHER Post-Test into one row")
    void progressJoinsOldAndNewLabels() throws Exception {
        submit("FALLING_WORDS", "PRE_TEST", "null");
        // The server counts the FALLING_WORDS Pre-Test as Bug Smasher's, or it would refuse this Post-Test.
        StudyProgress.practised(scoreRepository, student, "BUG_SMASHER", StudySessionRules.REQUIRED_PRACTICE_ROUNDS);
        submit("BUG_SMASHER", "POST_TEST", "{}");

        String csv = mockMvc.perform(get("/api/analytics/progress.csv").with(as(teacher)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        String[] lines = csv.split("\n");
        assertThat(lines).hasSize(2);
        List<String> header = Arrays.asList(lines[0].split(","));
        String[] cells = lines[1].split(",", -1);
        assertThat(cells[header.indexOf("Game")]).isEqualTo("Bug Smasher (Falling Code)");
        assertThat(cells[header.indexOf("Pre Attempts")]).isEqualTo("1");
        assertThat(cells[header.indexOf("Post Attempts")]).isEqualTo("1");
    }

    @Test
    @DisplayName("counts: negatives become 0, unknown tags count as other, absurd values are capped")
    void countRules() {
        Map<String, Integer> sent = new HashMap<>();
        sent.put("missing-terminator", -5);
        sent.put("loops", 2);
        sent.put("other", 1);
        sent.put(null, 1);
        sent.put("wrong-operator", Integer.MAX_VALUE);
        sent.put("incorrect-keyword", null);

        BugMisses m = BugMisses.from(sent);
        assertThat(m.getMissingTerminator()).isZero();
        assertThat(m.getOther()).isEqualTo(4);
        assertThat(m.getWrongOperator()).isEqualTo(10_000);
        assertThat(m.getIncorrectKeyword()).isZero();
        assertThat(BugMisses.from(null)).isNull();
    }
}
