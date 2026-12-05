package com.syntaxtype.demo.features.lesson;

import com.syntaxtype.demo.core.enums.Role;
import com.syntaxtype.demo.core.security.CustomUserDetails;
import com.syntaxtype.demo.features.lesson.entity.DrillAttempt;
import com.syntaxtype.demo.features.lesson.entity.Score;
import com.syntaxtype.demo.features.lesson.repository.DrillAttemptRepository;
import com.syntaxtype.demo.features.lesson.repository.ScoreRepository;
import com.syntaxtype.demo.features.user.entity.User;
import com.syntaxtype.demo.features.user.repository.UserRepository;
import com.syntaxtype.demo.support.StudyProgress;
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

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Syntax Sniper's speed figures and tiers through the API (SRS T2.1, T2.2):
 * what a submission stores, what the response says about the tier, and what
 * GET /api/scores/me/sniper-tier reports.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@DisplayName("Syntax Sniper submissions")
class SniperSubmissionTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private ScoreRepository scoreRepository;

    @Autowired
    private DrillAttemptRepository drillAttemptRepository;

    private User student;

    @BeforeEach
    void createStudent() {
        drillAttemptRepository.deleteAll();
        scoreRepository.deleteAll();

        User u = new User();
        u.setUsername("sniper-tester-" + System.nanoTime());
        u.setEmail(u.getUsername() + "@example.invalid");
        u.setPassword("irrelevant");
        u.setUserRole(Role.STUDENT);
        student = userRepository.save(u);
    }

    private RequestPostProcessor asStudent() {
        CustomUserDetails principal = new CustomUserDetails(student);
        return authentication(
                new UsernamePasswordAuthenticationToken(principal, "n/a", principal.getAuthorities()));
    }

    private ResultActions submit(String category, String body) throws Exception {
        return mockMvc.perform(post("/api/scores/" + category)
                .contentType("application/json").content(body)
                .with(asStudent()));
    }

    /**
     * A Practice round of two drills: 4 + 2 blanks all filled, 1 wrong key on
     * each, 3.5 s each. Completion time 8 s, 8 keystrokes, so 60 KPM and
     * 1333 ms per blank, and 75% keystroke accuracy.
     */
    private static String practiceRound(Integer tier, int accuracy) {
        return """
                {"score": 120, "accuracy": %d, "wpm": 0, "modeType": "PRACTICE", "timeSpent": 7,
                 "correctCount": 6, "totalCount": 8, "errorCount": 2, %s
                 "drills": [
                   {"itemId":"P2-01","cleared":true,"timeMs":3500,"misses":1,"blanks":4,"hits":4,
                    "tokenMisses":{"missing-semicolon":1}},
                   {"itemId":"P2-07","cleared":true,"timeMs":3500,"misses":1,"blanks":2,"hits":2,
                    "tokenMisses":{"missing-brace":1}}
                 ]}
                """.formatted(accuracy, tier == null ? "" : "\"tier\": " + tier + ",");
    }

    /** The latest saved session of the mode. */
    private Score lastSession(String mode) {
        return scoreRepository.findAll().stream()
                .filter(s -> mode.equals(s.getModeType()))
                .max(java.util.Comparator.comparing(Score::getId)).orElseThrow();
    }

    @Test
    @DisplayName("stores each drill's blanks, hits and wrong keys by token, and the session's KPM and time per blank")
    void storesFigures() throws Exception {
        String body = """
                {"score": 60, "accuracy": 50, "wpm": 0, "modeType": "PRE_TEST", "timeSpent": 30,
                 "correctCount": 5, "totalCount": 10, "errorCount": 5, "tier": 2,
                 "drills": [
                   {"itemId":"T2-01","cleared":true,"timeMs":4000,"misses":2,"blanks":3,"hits":1,
                    "tokenMisses":{"missing-semicolon":1,"missing-comma":1}},
                   {"itemId":"T2-02","cleared":false,"timeMs":23500,"misses":3,"blanks":5,"hits":9,
                    "tokenMisses":{"missing-parenthesis":2,"=":1,"missing-brace":-4}}
                 ]}
                """;
        submit("SYNTAX_SAVER", body).andExpect(status().isOk());

        List<DrillAttempt> rows = drillAttemptRepository.findAllWithSessionAndUser();
        // A cleared drill filled every blank, whatever the client says; hits never exceed the blanks.
        assertThat(rows).extracting(DrillAttempt::getBlanks).containsExactly(3, 5);
        assertThat(rows).extracting(DrillAttempt::getHits).containsExactly(3, 5);
        assertThat(rows.get(0).getTokenMisses().getSemicolon()).isEqualTo(1);
        assertThat(rows.get(0).getTokenMisses().getComma()).isEqualTo(1);
        assertThat(rows.get(1).getTokenMisses().getParenthesis()).isEqualTo(2);
        assertThat(rows.get(1).getTokenMisses().getOther()).isEqualTo(1);
        assertThat(rows.get(1).getTokenMisses().getBrace()).isZero();

        // 8 hits + 5 misses in 4000 + 23500 + 2500 ms of penalties = 30 s; 8 blanks.
        Score pre = lastSession("PRE_TEST");
        assertThat(pre.getKpm()).isEqualTo(26.0);
        assertThat(pre.getTimePerBlankMs()).isEqualTo(3_750);
        // Pre-Test and Post-Test have no tier.
        assertThat(pre.getTier()).isNull();
    }

    @Test
    @DisplayName("a drill's blanks are kept from 0 to 200")
    void blanksAreBounded() throws Exception {
        submit("SYNTAX_SAVER", """
                {"score": 60, "accuracy": 50, "wpm": 0, "modeType": "PRE_TEST", "timeSpent": 30,
                 "drills": [
                   {"itemId":"T2-01","cleared":true,"timeMs":4000,"misses":0,"blanks":5000,"hits":5000},
                   {"itemId":"T2-02","cleared":false,"timeMs":4000,"misses":0,"blanks":-3,"hits":2}
                 ]}
                """).andExpect(status().isOk());

        List<DrillAttempt> rows = drillAttemptRepository.findAllWithSessionAndUser();
        assertThat(rows).extracting(DrillAttempt::getBlanks).containsExactly(200, 0);
        assertThat(rows).extracting(DrillAttempt::getHits).containsExactly(200, 0);
    }

    @Test
    @DisplayName("drills without blanks or hits, as older pages send, save with no KPM")
    void olderPagesStillSave() throws Exception {
        submit("SYNTAX_SAVER", """
                {"score": 60, "accuracy": 50, "wpm": 0, "modeType": "PRE_TEST", "timeSpent": 30,
                 "drills": [{"itemId":"T2-01","cleared":true,"timeMs":4000,"misses":2}]}
                """).andExpect(status().isOk());

        DrillAttempt row = drillAttemptRepository.findAllWithSessionAndUser().get(0);
        assertThat(row.getBlanks()).isNull();
        assertThat(row.getHits()).isNull();
        assertThat(row.getTokenMisses()).isNull();
        Score pre = lastSession("PRE_TEST");
        assertThat(pre.getKpm()).isNull();
        assertThat(pre.getTimePerBlankMs()).isNull();
    }

    @Test
    @DisplayName("other games' drills keep no Syntax Sniper counts")
    void otherGamesIgnoreSniperFields() throws Exception {
        submit("BUG_SMASHER", """
                {"score": 60, "accuracy": 50, "wpm": 10, "modeType": "PRE_TEST", "timeSpent": 30, "tier": 2,
                 "drills": [{"itemId":"B-01","cleared":true,"timeMs":4000,"misses":2,"blanks":3,"hits":3,
                             "tokenMisses":{"missing-semicolon":2}}]}
                """).andExpect(status().isOk())
                .andExpect(jsonPath("$.sniperTier").doesNotExist());

        DrillAttempt row = drillAttemptRepository.findAllWithSessionAndUser().get(0);
        assertThat(row.getBlanks()).isNull();
        assertThat(row.getTokenMisses()).isNull();
        Score pre = lastSession("PRE_TEST");
        assertThat(pre.getKpm()).isNull();
        assertThat(pre.getTier()).isNull();
    }

    @Test
    @DisplayName("a Practice round stores its tier, and the second good round at Tier 1 moves the student up")
    void movesUpAfterTwoGoodRounds() throws Exception {
        StudyProgress.preTestTaken(scoreRepository, student, "SYNTAX_SAVER");

        submit("SYNTAX_SAVER", practiceRound(1, 92)).andExpect(status().isOk())
                .andExpect(jsonPath("$.sniperTier").value(1))
                .andExpect(jsonPath("$.tierPromoted").value(false));
        submit("SYNTAX_SAVER", practiceRound(1, 90)).andExpect(status().isOk())
                .andExpect(jsonPath("$.sniperTier").value(2))
                .andExpect(jsonPath("$.tierPromoted").value(true));

        Score last = lastSession("PRACTICE");
        assertThat(last.getTier()).isEqualTo(1);
        assertThat(last.getKpm()).isEqualTo(60.0);
        assertThat(last.getTimePerBlankMs()).isEqualTo(1_333);

        mockMvc.perform(get("/api/scores/me/sniper-tier").with(asStudent()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.tier").value(2))
                .andExpect(jsonPath("$.topTier").value(4))
                .andExpect(jsonPath("$.roundsAtTier").value(0))
                .andExpect(jsonPath("$.next.tier").value(3))
                .andExpect(jsonPath("$.next.rounds").value(2))
                .andExpect(jsonPath("$.next.accuracy").value(90))
                .andExpect(jsonPath("$.next.kpm").value(40));
    }

    @Test
    @DisplayName("rounds below 90% accuracy, or claiming another tier, don't move anyone up")
    void staysWhenRoundsDoNotQualify() throws Exception {
        StudyProgress.preTestTaken(scoreRepository, student, "SYNTAX_SAVER");

        submit("SYNTAX_SAVER", practiceRound(1, 85)).andExpect(status().isOk());
        submit("SYNTAX_SAVER", practiceRound(1, 90)).andExpect(status().isOk())
                .andExpect(jsonPath("$.tierPromoted").value(false));
        submit("SYNTAX_SAVER", practiceRound(3, 100)).andExpect(status().isOk());
        submit("SYNTAX_SAVER", practiceRound(9, 100)).andExpect(status().isOk())
                .andExpect(jsonPath("$.sniperTier").value(1));

        assertThat(lastSession("PRACTICE").getTier()).isNull();
        mockMvc.perform(get("/api/scores/me/sniper-tier").with(asStudent()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.tier").value(1))
                .andExpect(jsonPath("$.roundsAtTier").value(2))
                .andExpect(jsonPath("$.averageAccuracy").value(87.5))
                .andExpect(jsonPath("$.averageKpm").value(60.0));
    }

    @Test
    @DisplayName("a round without a tier, as older pages send, saves and doesn't count")
    void roundWithoutTier() throws Exception {
        StudyProgress.preTestTaken(scoreRepository, student, "SYNTAX_SAVER");

        submit("SYNTAX_SAVER", practiceRound(null, 100)).andExpect(status().isOk())
                .andExpect(jsonPath("$.sniperTier").value(1));

        assertThat(lastSession("PRACTICE").getTier()).isNull();
    }

    @Test
    @DisplayName("the tier needs a signed-in player")
    void tierNeedsSignIn() throws Exception {
        mockMvc.perform(get("/api/scores/me/sniper-tier"))
                .andExpect(result -> assertThat(result.getResponse().getStatus()).isIn(401, 403));
    }
}
