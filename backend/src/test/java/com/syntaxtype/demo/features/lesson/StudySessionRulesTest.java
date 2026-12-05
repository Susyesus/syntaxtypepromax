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
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

import static com.syntaxtype.demo.features.lesson.controller.ScoreController.acceptedSubmissionId;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * The server's checks on Pre-Test, Practice and Post-Test sessions (SDD:
 * order and integrity are checked on the server, not only in the browser),
 * session numbers, and safe retries.
 *
 * The order rules mirror the browser's (frontend shared/assessment/modes.js).
 * If the two disagree, a student the browser lets through loses the session,
 * so each rule is pinned from both sides: the session it lets in and the one
 * it keeps out.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@DisplayName("Study session rules")
class StudySessionRulesTest {

    private static final int REQUIRED = StudySessionRules.REQUIRED_PRACTICE_ROUNDS;

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private ScoreRepository scoreRepository;

    @Autowired
    private DrillAttemptRepository drillAttemptRepository;

    @Autowired
    private PlatformTransactionManager transactionManager;

    private User student;
    private User teacher;

    @BeforeEach
    void createUsers() {
        drillAttemptRepository.deleteAll();
        scoreRepository.deleteAll();
        student = saveUser("rules-student-", Role.STUDENT);
        teacher = saveUser("rules-teacher-", Role.TEACHER);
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

    /** The numbers a real session sends: 8 right + 2 wrong = 10, in 40 seconds. */
    private static String session(String mode) {
        return """
                {"score": 120, "accuracy": 80, "wpm": 0, "modeType": "%s", "timeSpent": 40,
                 "correctCount": 8, "totalCount": 10, "errorCount": 2}""".formatted(mode);
    }

    private ResultActions send(User user, String category, String body) throws Exception {
        return mockMvc.perform(post("/api/scores/" + category)
                .contentType("application/json").content(body)
                .with(as(user)));
    }

    private ResultActions play(User user, String category, String mode) throws Exception {
        return send(user, category, session(mode));
    }

    /** The saved sessions in this mode, in save order. */
    private List<Score> saved(String mode) {
        return inSaveOrder().stream().filter(s -> mode.equals(s.getModeType())).toList();
    }

    private List<Score> inSaveOrder() {
        return scoreRepository.findAll().stream().sorted(Comparator.comparing(Score::getId)).toList();
    }

    // ── The order, for students ──────────────────────────────────────────────

    @Test
    @DisplayName("the whole study path is accepted: Pre-Test, the practice rounds, Post-Test, more practice")
    void fullPathIsAccepted() throws Exception {
        play(student, "SYNTAX_SAVER", "PRE_TEST").andExpect(status().isOk());
        for (int i = 0; i < REQUIRED; i++) {
            play(student, "SYNTAX_SAVER", "PRACTICE").andExpect(status().isOk());
        }
        play(student, "SYNTAX_SAVER", "POST_TEST").andExpect(status().isOk());
        play(student, "SYNTAX_SAVER", "PRACTICE").andExpect(status().isOk());

        assertThat(saved("PRE_TEST")).hasSize(1);
        assertThat(saved("PRACTICE")).hasSize(REQUIRED + 1);
        assertThat(saved("POST_TEST")).hasSize(1);
    }

    @Test
    @DisplayName("a second Pre-Test is refused with the reason, and nothing is saved")
    void secondPreTestRefused() throws Exception {
        play(student, "SYNTAX_SAVER", "PRE_TEST").andExpect(status().isOk());

        play(student, "SYNTAX_SAVER", "PRE_TEST")
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("You have already taken this game's Pre-Test."));
        assertThat(saved("PRE_TEST")).hasSize(1);
    }

    @Test
    @DisplayName("Practice before the Pre-Test is refused")
    void practiceBeforePreTestRefused() throws Exception {
        play(student, "CODE_CHALLENGES", "PRACTICE")
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("Take this game's Pre-Test before Practice."));
        assertThat(scoreRepository.findAll()).isEmpty();
    }

    @Test
    @DisplayName("Practice pauses after the required rounds until the Post-Test is taken")
    void practicePausesAtTheRequiredRounds() throws Exception {
        StudyProgress.preTestTaken(scoreRepository, student, "CODE_CHALLENGES");
        StudyProgress.practised(scoreRepository, student, "CODE_CHALLENGES", REQUIRED - 1);

        play(student, "CODE_CHALLENGES", "PRACTICE").andExpect(status().isOk());
        play(student, "CODE_CHALLENGES", "PRACTICE")
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message")
                        .value("You have finished the 10 practice rounds. Take the Post-Test next."));
        assertThat(saved("PRACTICE")).hasSize(REQUIRED);
    }

    @Test
    @DisplayName("a Post-Test before the Pre-Test is refused")
    void postTestBeforePreTestRefused() throws Exception {
        play(student, "SYNTAX_SAVER", "POST_TEST")
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("Take this game's Pre-Test first."));
    }

    @Test
    @DisplayName("a Post-Test one practice round short is refused")
    void postTestOneRoundShortRefused() throws Exception {
        StudyProgress.preTestTaken(scoreRepository, student, "SYNTAX_SAVER");
        StudyProgress.practised(scoreRepository, student, "SYNTAX_SAVER", REQUIRED - 1);

        play(student, "SYNTAX_SAVER", "POST_TEST")
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("Finish the 10 practice rounds before the Post-Test."));
        assertThat(saved("POST_TEST")).isEmpty();
    }

    @Test
    @DisplayName("a second Post-Test is refused")
    void secondPostTestRefused() throws Exception {
        StudyProgress.readyForPostTest(scoreRepository, student, "SYNTAX_SAVER");
        play(student, "SYNTAX_SAVER", "POST_TEST").andExpect(status().isOk());

        play(student, "SYNTAX_SAVER", "POST_TEST")
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("You have already taken this game's Post-Test."));
    }

    @Test
    @DisplayName("practice saved before the Pre-Test doesn't count toward the Post-Test")
    void practiceBeforePreTestDoesNotCount() throws Exception {
        // Possible before the order was enforced anywhere.
        StudyProgress.practised(scoreRepository, student, "SYNTAX_SAVER", REQUIRED);
        StudyProgress.preTestTaken(scoreRepository, student, "SYNTAX_SAVER");

        play(student, "SYNTAX_SAVER", "POST_TEST").andExpect(status().isConflict());
        play(student, "SYNTAX_SAVER", "PRACTICE").andExpect(status().isOk());
    }

    @Test
    @DisplayName("each game has its own order")
    void gamesAreSeparate() throws Exception {
        StudyProgress.readyForPostTest(scoreRepository, student, "SYNTAX_SAVER");

        play(student, "CODE_CHALLENGES", "PRACTICE").andExpect(status().isConflict());
        play(student, "CODE_CHALLENGES", "PRE_TEST").andExpect(status().isOk());
    }

    @Test
    @DisplayName("FALLING_WORDS and BUG_SMASHER sessions are one game's")
    void fallingLabelsAreOneGame() throws Exception {
        StudyProgress.preTestTaken(scoreRepository, student, "FALLING_WORDS");

        play(student, "BUG_SMASHER", "PRE_TEST").andExpect(status().isConflict());
        play(student, "BUG_SMASHER", "PRACTICE").andExpect(status().isOk());
    }

    @Test
    @DisplayName("teachers can replay tests in any order")
    void teachersAreNotHeldToTheOrder() throws Exception {
        play(teacher, "SYNTAX_SAVER", "POST_TEST").andExpect(status().isOk());
        play(teacher, "SYNTAX_SAVER", "PRE_TEST").andExpect(status().isOk());
        play(teacher, "SYNTAX_SAVER", "PRE_TEST").andExpect(status().isOk());
    }

    // ── The numbers ──────────────────────────────────────────────────────────

    @Test
    @DisplayName("numbers no game sends are refused with the reason, and nothing is saved")
    void impossibleNumbersRefused() throws Exception {
        String[][] cases = {
                {"\"timeSpent\": 40", "\"timeSpent\": 0", "A played session takes at least 1 second."},
                {"\"timeSpent\": 40,", "", "A played session takes at least 1 second."},
                {"\"errorCount\": 2", "\"errorCount\": 3", "Correct plus errors must equal the total."},
                {"\"totalCount\": 10", "\"totalCount\": 2", "Correct plus errors must equal the total."},
                {"\"correctCount\": 8, \"totalCount\": 10, \"errorCount\": 2",
                        "\"correctCount\": -2, \"totalCount\": 0, \"errorCount\": 2", "Counts can't be negative."},
                {"\"accuracy\": 80", "\"accuracy\": 101", "Accuracy must be from 0 to 100."},
                {"\"accuracy\": 80", "\"accuracy\": -1", "Accuracy must be from 0 to 100."},
                {"\"score\": 120", "\"score\": -5", "The score can't be negative."},
                {"\"wpm\": 0", "\"wpm\": -1", "WPM can't be negative."},
                {"\"errorCount\": 2", "\"errorCount\": 2, \"focusLosses\": -1", "Focus losses can't be negative."},
        };
        for (String[] c : cases) {
            String body = session("PRE_TEST").replace(c[0], c[1]);
            assertThat(body).as("case %s", Arrays.toString(c)).isNotEqualTo(session("PRE_TEST"));
            send(student, "SYNTAX_SAVER", body)
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.message").value(c[2]));
        }
        assertThat(scoreRepository.findAll()).isEmpty();
    }

    @Test
    @DisplayName("the edges of the number rules are accepted")
    void numberEdgesAccepted() throws Exception {
        // 1 second, accuracy 0 and 100, and nothing answered are all real sessions.
        send(student, "SYNTAX_SAVER", """
                {"score": 0, "accuracy": 0, "wpm": 0, "modeType": "PRE_TEST", "timeSpent": 1,
                 "correctCount": 0, "totalCount": 0, "errorCount": 0}""").andExpect(status().isOk());
        send(teacher, "SYNTAX_SAVER", session("PRE_TEST").replace("\"accuracy\": 80", "\"accuracy\": 100"))
                .andExpect(status().isOk());
    }

    @Test
    @DisplayName("teachers' numbers are checked too")
    void teachersNumbersAreChecked() throws Exception {
        send(teacher, "SYNTAX_SAVER", session("PRE_TEST").replace("\"timeSpent\": 40", "\"timeSpent\": 0"))
                .andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("an unknown mode, or a mode on a game outside the study, is refused")
    void unknownModeAndGameRefused() throws Exception {
        play(student, "SYNTAX_SAVER", "WARMUP")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("Unknown mode. Use PRE_TEST, PRACTICE or POST_TEST."));
        play(student, "GALAXY", "PRE_TEST")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("Only Syntax Sniper, Translation Terminal and Falling Code "
                        + "have Pre-Test, Practice and Post-Test sessions."));
        assertThat(scoreRepository.findAll()).isEmpty();
    }

    @Test
    @DisplayName("a mode in lower case is stored the way the exports read it")
    void modeIsStoredInCanonicalForm() throws Exception {
        play(student, "SYNTAX_SAVER", "pre_test").andExpect(status().isOk());
        assertThat(saved("PRE_TEST")).hasSize(1);
    }

    @Test
    @DisplayName("plays without a mode aren't checked, as before")
    void playsWithoutAModeAreUnchecked() throws Exception {
        send(student, "GRID", "{\"score\": 30, \"wpm\": 0, \"accuracy\": 60}").andExpect(status().isOk());
        send(student, "SYNTAX_SAVER", "{\"score\": 10}").andExpect(status().isOk());

        assertThat(scoreRepository.findAll())
                .hasSize(2)
                .allSatisfy(s -> {
                    assertThat(s.getModeType()).isNull();
                    assertThat(s.getSessionNo()).isNull();
                });
    }

    @Test
    @DisplayName("focus losses are stored as sent; none sent, or a negative count on a play without a mode, stores null")
    void focusLossesAreStored() throws Exception {
        send(student, "BUG_SMASHER", session("PRE_TEST").replace("\"errorCount\": 2", "\"errorCount\": 2, \"focusLosses\": 3"))
                .andExpect(status().isOk());
        send(student, "BUG_SMASHER", session("PRACTICE").replace("\"errorCount\": 2", "\"errorCount\": 2, \"focusLosses\": 0"))
                .andExpect(status().isOk());
        play(student, "BUG_SMASHER", "PRACTICE").andExpect(status().isOk());
        send(student, "GRID", "{\"score\": 30, \"focusLosses\": -4}").andExpect(status().isOk());

        assertThat(inSaveOrder()).extracting(Score::getFocusLosses).containsExactly(3, 0, null, null);
    }

    // ── Session numbers ──────────────────────────────────────────────────────

    @Test
    @DisplayName("each session stores its number among the same game's sessions of its mode")
    void sessionNumbersAreStored() throws Exception {
        play(student, "BUG_SMASHER", "PRE_TEST").andExpect(status().isOk());
        play(student, "BUG_SMASHER", "PRACTICE").andExpect(status().isOk());
        play(student, "FALLING_WORDS", "PRACTICE").andExpect(status().isOk());
        play(student, "BUG_SMASHER", "PRACTICE").andExpect(status().isOk());
        play(student, "SYNTAX_SAVER", "PRE_TEST").andExpect(status().isOk());

        assertThat(inSaveOrder().stream()
                .map(s -> s.getChallengeType() + " " + s.getModeType() + " " + s.getSessionNo())
                .toList())
                .containsExactly(
                        "BUG_SMASHER PRE_TEST 1",
                        "BUG_SMASHER PRACTICE 1",
                        "FALLING_WORDS PRACTICE 2",
                        "BUG_SMASHER PRACTICE 3",
                        "SYNTAX_SAVER PRE_TEST 1");
    }

    @Test
    @DisplayName("numbering continues from sessions saved before numbers were stored")
    void numberingContinuesFromOlderRows() throws Exception {
        StudyProgress.preTestTaken(scoreRepository, student, "SYNTAX_SAVER");
        StudyProgress.practised(scoreRepository, student, "SYNTAX_SAVER", 3);

        play(student, "SYNTAX_SAVER", "PRACTICE").andExpect(status().isOk());

        assertThat(saved("PRACTICE")).extracting(Score::getSessionNo).containsExactly(null, null, null, 4);
    }

    @Test
    @DisplayName("sessions.csv shows the stored number, and works it out for older rows")
    void sessionsCsvUsesTheStoredNumber() throws Exception {
        StudyProgress.preTestTaken(scoreRepository, student, "SYNTAX_SAVER");
        Score stored = new Score();
        stored.setUser(student);
        stored.setChallengeType("SYNTAX_SAVER");
        stored.setModeType("PRACTICE");
        stored.setTimeInSeconds(30);
        stored.setSubmittedAt(LocalDateTime.now());
        // Not what the rows would give (1), so the column can only show it if it reads the stored value.
        stored.setSessionNo(7);
        scoreRepository.save(stored);

        String csv = mockMvc.perform(get("/api/analytics/sessions.csv").with(as(teacher)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        String[] lines = csv.split("\n");
        List<String> header = Arrays.asList(lines[0].split(","));
        int mode = header.indexOf("Mode");
        int number = header.indexOf("Session No");

        assertThat(Arrays.stream(lines).skip(1)
                .map(line -> line.split(",", -1))
                .map(cells -> cells[mode] + " " + cells[number])
                .toList())
                .containsExactly("PRE_TEST 1", "PRACTICE 7");
    }

    // ── Retries ──────────────────────────────────────────────────────────────

    private static String withId(String body, String submissionId) {
        return body.replace("{", "{\"submissionId\": \"" + submissionId + "\", ");
    }

    @Test
    @DisplayName("a retried submission saves the session once and gets a 200 again")
    void retrySavesOnce() throws Exception {
        String id = "6f1c2a7e-8d3b-4c5e-9f00-1a2b3c4d5e6f";

        send(student, "SYNTAX_SAVER", withId(session("PRE_TEST"), id)).andExpect(status().isOk());
        // Without the id this second Pre-Test would be refused as out of order.
        send(student, "SYNTAX_SAVER", withId(session("PRE_TEST"), id))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        assertThat(saved("PRE_TEST")).singleElement()
                .satisfies(s -> assertThat(s.getSubmissionId()).isEqualTo(id));
    }

    @Test
    @DisplayName("a retried casual play saves once too")
    void retryOfCasualPlaySavesOnce() throws Exception {
        String body = withId("{\"score\": 30, \"wpm\": 0, \"accuracy\": 60}", "grid-0000000000000001");
        send(student, "GRID", body).andExpect(status().isOk());
        send(student, "GRID", body).andExpect(status().isOk());

        assertThat(scoreRepository.findAll()).hasSize(1);
    }

    @Test
    @DisplayName("ids are per account: another student's session with the same id is saved")
    void idsArePerAccount() throws Exception {
        User other = saveUser("rules-other-", Role.STUDENT);
        String id = "11111111-2222-3333-4444-555555555555";

        send(student, "SYNTAX_SAVER", withId(session("PRE_TEST"), id)).andExpect(status().isOk());
        send(other, "SYNTAX_SAVER", withId(session("PRE_TEST"), id)).andExpect(status().isOk());

        assertThat(saved("PRE_TEST")).hasSize(2);
    }

    @Test
    @DisplayName("the id shape rule: a malformed id is dropped, never the session")
    void submissionIdRule() throws Exception {
        assertThat(acceptedSubmissionId("6f1c2a7e-8d3b-4c5e-9f00-1a2b3c4d5e6f"))
                .isEqualTo("6f1c2a7e-8d3b-4c5e-9f00-1a2b3c4d5e6f");
        assertThat(acceptedSubmissionId("0123456789abcdef")).isEqualTo("0123456789abcdef");
        assertThat(acceptedSubmissionId("0123456789abcde")).isNull();
        assertThat(acceptedSubmissionId("a".repeat(65))).isNull();
        assertThat(acceptedSubmissionId("=HYPERLINK(\"x\")-0000000")).isNull();
        assertThat(acceptedSubmissionId(null)).isNull();

        send(student, "SYNTAX_SAVER", withId(session("PRE_TEST"), "not an id")).andExpect(status().isOk());
        assertThat(saved("PRE_TEST")).singleElement()
                .satisfies(s -> assertThat(s.getSubmissionId()).isNull());
    }

    @Test
    @DisplayName("the id stays on the server; the session number goes out")
    void idIsNotInTheJson() throws Exception {
        send(student, "SYNTAX_SAVER", withId(session("PRE_TEST"), "6f1c2a7e-8d3b-4c5e-9f00-1a2b3c4d5e6f"))
                .andExpect(status().isOk());

        String json = mockMvc.perform(get("/api/scores/me").with(as(student)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertThat(json).doesNotContain("submissionId").doesNotContain("6f1c2a7e");
        assertThat(json).contains("\"sessionNo\":1");
    }

    // ── One account, one submission at a time ────────────────────────────────

    @Test
    @DisplayName("a submission waits while the account's row is locked, so two can't pass one check")
    void submissionsWaitForTheAccountLock() throws Exception {
        TransactionTemplate tx = new TransactionTemplate(transactionManager);
        CountDownLatch locked = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        ExecutorService threads = Executors.newFixedThreadPool(2);
        try {
            Future<?> holder = threads.submit(() -> tx.executeWithoutResult(status -> {
                userRepository.findByIdForUpdate(student.getUserId()).orElseThrow();
                locked.countDown();
                try {
                    release.await(5, TimeUnit.SECONDS);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }));
            assertThat(locked.await(5, TimeUnit.SECONDS)).isTrue();

            Future<Integer> submission = threads.submit(() -> play(student, "SYNTAX_SAVER", "PRE_TEST")
                    .andReturn().getResponse().getStatus());
            assertThatThrownBy(() -> submission.get(400, TimeUnit.MILLISECONDS))
                    .isInstanceOf(TimeoutException.class);

            release.countDown();
            holder.get(5, TimeUnit.SECONDS);
            assertThat(submission.get(5, TimeUnit.SECONDS)).isEqualTo(200);
        } finally {
            release.countDown();
            threads.shutdownNow();
        }
    }
}
