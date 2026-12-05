package com.syntaxtype.demo.features.statistics.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.syntaxtype.demo.core.enums.Role;
import com.syntaxtype.demo.core.security.CustomUserDetails;
import com.syntaxtype.demo.features.lesson.entity.BugMisses;
import com.syntaxtype.demo.features.lesson.entity.Score;
import com.syntaxtype.demo.features.lesson.repository.DrillAttemptRepository;
import com.syntaxtype.demo.features.lesson.repository.ScoreRepository;
import com.syntaxtype.demo.features.statistics.repository.LeaderboardRepository;
import com.syntaxtype.demo.features.user.entity.User;
import com.syntaxtype.demo.features.user.repository.UserRepository;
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

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * sessions.csv, the per-session study export (SRS v3.0 T6.2): one row per
 * saved session of the three study games, numbered per mode, with day-first
 * timestamps, Bug Smasher's missed bugs by category, and no cell that can run
 * as a spreadsheet formula.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@DisplayName("sessions.csv")
class SessionsCsvTest {

    private static final LocalDateTime DAY = LocalDateTime.of(2026, 9, 16, 9, 40, 5);

    private static final String HEADER = "Game,Challenge Type,Name,Username,Section,Mode,Session,Session No,"
            + "Submitted At,Score,Accuracy (%),WPM,Correct,Errors,Total,Time (s),"
            + "Missed Bugs (Missing Terminator),Missed Bugs (Mismatched Delimiter),"
            + "Missed Bugs (Incorrect Keyword),Missed Bugs (Malformed Declaration),"
            + "Missed Bugs (Wrong Operator),Missed Bugs (Other),Test Set,KPM,Time per Blank (ms),Tier,Focus Losses";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private ScoreRepository scoreRepository;

    @Autowired
    private DrillAttemptRepository drillAttemptRepository;

    @Autowired
    private LeaderboardRepository leaderboardRepository;

    private User teacher;

    @BeforeEach
    void clean() {
        drillAttemptRepository.deleteAll();
        scoreRepository.deleteAll();
        leaderboardRepository.deleteAll();
        teacher = saveUser("csv-teacher-", Role.TEACHER);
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

    /** A student with a profile, made the way the app makes one. */
    private User student(String prefix, String first, String last, String section) throws Exception {
        User u = saveUser(prefix, Role.STUDENT);
        Map<String, String> profile = Map.of(
                "firstName", first, "lastName", last, "universityEmail", u.getEmail(),
                "course", "BSIT", "yearLevel", "2", "className", "IT 2", "section", section);
        mockMvc.perform(post("/api/students").param("userId", u.getUserId().toString())
                        .contentType("application/json").content(objectMapper.writeValueAsString(profile))
                        .with(as(u)))
                .andExpect(status().isOk());
        return u;
    }

    private Score session(User u, String type, String mode, LocalDateTime at) {
        Score s = new Score();
        s.setUser(u);
        s.setChallengeType(type);
        s.setModeType(mode);
        s.setSubmittedAt(at);
        s.setScore(120);
        s.setAccuracy(80);
        s.setWpm(30);
        s.setCorrectCount(8);
        s.setErrorCount(2);
        s.setTotalCount(10);
        s.setTimeInSeconds(60);
        return scoreRepository.save(s);
    }

    private String download(String path) throws Exception {
        return mockMvc.perform(get(path).with(as(teacher)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
    }

    /** Rows as column → cell, for exports whose cells hold no commas. */
    private static List<Map<String, String>> rows(String csv) {
        String[] lines = csv.split("\n");
        String[] header = lines[0].split(",", -1);
        List<Map<String, String>> rows = new ArrayList<>();
        for (int i = 1; i < lines.length; i++) {
            String[] cells = lines[i].split(",", -1);
            assertThat(cells).hasSameSizeAs(header);
            Map<String, String> row = new LinkedHashMap<>();
            for (int c = 0; c < header.length; c++) row.put(header[c], cells[c]);
            rows.add(row);
        }
        return rows;
    }

    private static List<String> missedBugs(Map<String, String> row) {
        return row.entrySet().stream()
                .filter(e -> e.getKey().startsWith("Missed Bugs"))
                .map(Map.Entry::getValue)
                .toList();
    }

    @Test
    @DisplayName("has one row per study-game session, with every T6.2 field")
    void oneRowPerStudySession() throws Exception {
        User ana = student("csv-ana-", "Ana", "Cruz", "BSIT-2A");
        Score sniper = session(ana, "SYNTAX_SAVER", "PRE_TEST", DAY);
        session(ana, "TYPING_TESTS", null, DAY.plusMinutes(1));

        mockMvc.perform(get("/api/analytics/sessions.csv").with(as(teacher)))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Type", "text/csv;charset=UTF-8"))
                .andExpect(header().string("Content-Disposition", "attachment; filename=\"sessions.csv\""));

        String csv = download("/api/analytics/sessions.csv");
        assertThat(csv.split("\n")[0]).isEqualTo(HEADER);
        List<Map<String, String>> rows = rows(csv);
        assertThat(rows).hasSize(1);
        Map<String, String> r = rows.get(0);
        assertThat(r.get("Game")).isEqualTo("Syntax Sniper");
        assertThat(r.get("Challenge Type")).isEqualTo("SYNTAX_SAVER");
        assertThat(r.get("Name")).isEqualTo("Ana Cruz");
        assertThat(r.get("Username")).isEqualTo(ana.getUsername());
        assertThat(r.get("Section")).isEqualTo("BSIT-2A");
        assertThat(r.get("Mode")).isEqualTo("PRE_TEST");
        assertThat(r.get("Session")).isEqualTo(sniper.getId().toString());
        assertThat(r.get("Session No")).isEqualTo("1");
        assertThat(r.get("Submitted At")).isEqualTo("16/09/2026 09:40:05");
        assertThat(List.of(r.get("Score"), r.get("Accuracy (%)"), r.get("WPM"), r.get("Correct"),
                r.get("Errors"), r.get("Total"), r.get("Time (s)")))
                .containsExactly("120", "80", "30", "8", "2", "10", "60");
    }

    @Test
    @DisplayName("numbers a student's sessions per game and mode in the order they were saved")
    void sessionNumbersFollowSaveOrder() throws Exception {
        User ana = student("csv-ana-", "Ana", "Cruz", "BSIT-2A");
        // Saved out of order, so the numbers have to come from the times.
        Score third = session(ana, "BUG_SMASHER", "PRACTICE", DAY.plusMinutes(30));
        Score first = session(ana, "FALLING_WORDS", "PRACTICE", DAY.plusMinutes(10));
        Score second = session(ana, "BUG_SMASHER", "PRACTICE", DAY.plusMinutes(20));
        Score pre = session(ana, "FALLING_WORDS", "PRE_TEST", DAY);
        Score retake = session(ana, "BUG_SMASHER", "PRE_TEST", DAY.plusMinutes(40));
        Score sniper = session(ana, "SYNTAX_SAVER", "PRACTICE", DAY.plusMinutes(15));
        Score beforeModes = session(ana, "FALLING_WORDS", null, DAY.minusDays(30));

        Map<String, String> no = rows(download("/api/analytics/sessions.csv")).stream()
                .collect(Collectors.toMap(r -> r.get("Session"), r -> r.get("Session No")));
        assertThat(no).containsEntry(first.getId().toString(), "1")
                .containsEntry(second.getId().toString(), "2")
                .containsEntry(third.getId().toString(), "3")
                .containsEntry(pre.getId().toString(), "1")
                .containsEntry(retake.getId().toString(), "2")
                .containsEntry(sniper.getId().toString(), "1")
                .containsEntry(beforeModes.getId().toString(), "");
    }

    @Test
    @DisplayName("groups rows by student, then game, oldest first")
    void groupedByStudentThenGame() throws Exception {
        User zoe = student("csv-zoe-", "Zoe", "Lim", "S1");
        User amy = student("csv-amy-", "Amy", "Tan", "S1");
        session(zoe, "SYNTAX_SAVER", "PRE_TEST", DAY);
        session(amy, "CODE_CHALLENGES", "PRE_TEST", DAY.plusMinutes(5));
        session(amy, "BUG_SMASHER", "PRACTICE", DAY.plusMinutes(9));
        session(amy, "FALLING_WORDS", "PRE_TEST", DAY.plusMinutes(1));

        List<String> order = rows(download("/api/analytics/sessions.csv")).stream()
                .map(r -> r.get("Name") + " | " + r.get("Game") + " | " + r.get("Mode"))
                .toList();
        assertThat(order).containsExactly(
                "Amy Tan | Bug Smasher (Falling Code) | PRE_TEST",
                "Amy Tan | Bug Smasher (Falling Code) | PRACTICE",
                "Amy Tan | Translation Terminal | PRE_TEST",
                "Zoe Lim | Syntax Sniper | PRE_TEST");
    }

    @Test
    @DisplayName("Bug Smasher rows show missed bugs by category and the label they were saved under")
    void bugMissColumns() throws Exception {
        User ana = student("csv-ana-", "Ana", "Cruz", "BSIT-2A");
        Score bug = session(ana, "BUG_SMASHER", "PRE_TEST", DAY);
        bug.setBugMisses(BugMisses.from(Map.of("missing-terminator", 1, "incorrect-keyword", 6, "other", 2)));
        scoreRepository.save(bug);
        session(ana, "FALLING_WORDS", "PRACTICE", DAY.plusMinutes(1));
        session(ana, "SYNTAX_SAVER", "PRE_TEST", DAY.plusMinutes(2));

        Map<String, Map<String, String>> byType = rows(download("/api/analytics/sessions.csv")).stream()
                .collect(Collectors.toMap(r -> r.get("Challenge Type"), r -> r));
        assertThat(missedBugs(byType.get("BUG_SMASHER"))).containsExactly("1", "0", "6", "0", "0", "2");
        assertThat(byType.get("FALLING_WORDS").get("Game")).isEqualTo("Bug Smasher (Falling Code)");
        assertThat(missedBugs(byType.get("FALLING_WORDS"))).containsOnly("");
        assertThat(missedBugs(byType.get("SYNTAX_SAVER"))).containsOnly("");
    }

    @Test
    @DisplayName("Syntax Sniper rows show KPM, time per blank and the Practice tier; others leave them empty")
    void sniperColumns() throws Exception {
        User ana = student("csv-ana-", "Ana", "Cruz", "BSIT-2A");
        Score sniper = session(ana, "SYNTAX_SAVER", "PRACTICE", DAY);
        sniper.setKpm(42.5);
        sniper.setTimePerBlankMs(1_870);
        sniper.setTier(3);
        scoreRepository.save(sniper);
        Score whole = session(ana, "SYNTAX_SAVER", "PRE_TEST", DAY.plusMinutes(1));
        whole.setKpm(30.0);
        whole.setTimePerBlankMs(2_400);
        scoreRepository.save(whole);
        session(ana, "SYNTAX_SAVER", "POST_TEST", DAY.plusMinutes(2));
        session(ana, "BUG_SMASHER", "PRACTICE", DAY.plusMinutes(3));

        Map<String, List<String>> byMode = rows(download("/api/analytics/sessions.csv")).stream()
                .collect(Collectors.toMap(r -> r.get("Challenge Type") + " " + r.get("Mode"),
                        r -> List.of(r.get("KPM"), r.get("Time per Blank (ms)"), r.get("Tier"))));
        assertThat(byMode.get("SYNTAX_SAVER PRACTICE")).containsExactly("42.5", "1870", "3");
        assertThat(byMode.get("SYNTAX_SAVER PRE_TEST")).containsExactly("30", "2400", "");
        assertThat(byMode.get("SYNTAX_SAVER POST_TEST")).containsOnly("");
        assertThat(byMode.get("BUG_SMASHER PRACTICE")).containsOnly("");
    }

    @Test
    @DisplayName("Focus Losses shows the count a session was saved with, and is empty where none was sent")
    void focusLossesColumn() throws Exception {
        User ana = student("csv-ana-", "Ana", "Cruz", "BSIT-2A");
        Score lost = session(ana, "BUG_SMASHER", "PRE_TEST", DAY);
        lost.setFocusLosses(4);
        scoreRepository.save(lost);
        Score kept = session(ana, "BUG_SMASHER", "PRACTICE", DAY.plusMinutes(1));
        kept.setFocusLosses(0);
        scoreRepository.save(kept);
        session(ana, "SYNTAX_SAVER", "PRE_TEST", DAY.plusMinutes(2));

        Map<String, String> byMode = rows(download("/api/analytics/sessions.csv")).stream()
                .collect(Collectors.toMap(r -> r.get("Challenge Type") + " " + r.get("Mode"), r -> r.get("Focus Losses")));
        assertThat(byMode).containsEntry("BUG_SMASHER PRE_TEST", "4")
                .containsEntry("BUG_SMASHER PRACTICE", "0")
                .containsEntry("SYNTAX_SAVER PRE_TEST", "");
    }

    @Test
    @DisplayName("drills.csv shows a Syntax Sniper drill's blanks, hits, figures and wrong keys by token")
    void drillsCsvSniperColumns() throws Exception {
        User ana = student("csv-ana-", "Ana", "Cruz", "BSIT-2A");
        mockMvc.perform(post("/api/scores/SYNTAX_SAVER")
                        .contentType("application/json").content("""
                                {"score": 100, "accuracy": 67, "wpm": 0, "modeType": "PRE_TEST", "timeSpent": 9,
                                 "correctCount": 4, "totalCount": 6, "errorCount": 2,
                                 "drills": [
                                   {"itemId":"T2-01","cleared":true,"timeMs":9000,"misses":2,"blanks":4,"hits":4,
                                    "tokenMisses":{"missing-semicolon":1,"missing-parenthesis":1}},
                                   {"itemId":"T2-02","cleared":true,"timeMs":2000,"misses":0}
                                 ]}""")
                        .with(as(ana)))
                .andExpect(status().isOk());

        String csv = download("/api/analytics/drills.csv");
        assertThat(csv.split("\n")[0]).endsWith(",Test Set,Tier,Blanks,Hits,Keystroke Accuracy (%),"
                + "Completion Time (ms),Time per Blank (ms),KPM,Token Misses (Semicolon),Token Misses (Comma),"
                + "Token Misses (Brace),Token Misses (Parenthesis),Token Misses (Other)");
        List<Map<String, String>> rows = rows(csv);
        List<String> sniperCells = List.of("Tier", "Blanks", "Hits", "Keystroke Accuracy (%)", "Completion Time (ms)",
                "Time per Blank (ms)", "KPM", "Token Misses (Semicolon)", "Token Misses (Comma)",
                "Token Misses (Brace)", "Token Misses (Parenthesis)", "Token Misses (Other)");

        // 4 hits and 2 wrong keys in 9 s plus 1 s of penalties.
        assertThat(sniperCells.stream().map(rows.get(0)::get))
                .containsExactly("", "4", "4", "67", "10000", "2500", "36", "1", "0", "0", "1", "0");
        // A drill sent without the counts, as older pages do.
        assertThat(sniperCells.stream().map(rows.get(1)::get)).containsOnly("");

        // A Practice round's drills carry the round's tier.
        mockMvc.perform(post("/api/scores/SYNTAX_SAVER")
                        .contentType("application/json").content("""
                                {"score": 20, "accuracy": 100, "wpm": 0, "modeType": "PRACTICE", "timeSpent": 2, "tier": 2,
                                 "correctCount": 2, "totalCount": 2, "errorCount": 0,
                                 "drills": [{"itemId":"P2-06","cleared":true,"timeMs":2000,"misses":0,"blanks":2,"hits":2}]}""")
                        .with(as(ana)))
                .andExpect(status().isOk());
        Map<String, String> practice = rows(download("/api/analytics/drills.csv")).stream()
                .filter(r -> "PRACTICE".equals(r.get("Mode"))).findFirst().orElseThrow();
        assertThat(practice.get("Tier")).isEqualTo("2");
    }

    @Test
    @DisplayName("text a student typed cannot run as a spreadsheet formula")
    void formulaCellsStayText() throws Exception {
        User mal = student("csv-mal-", "=HYPERLINK(\"http://example.invalid\")", "Smith, Jr.", "@risk");
        session(mal, "SYNTAX_SAVER", "PRE_TEST", DAY);

        String row = download("/api/analytics/sessions.csv").split("\n")[1];
        assertThat(row).startsWith("Syntax Sniper,SYNTAX_SAVER,\"'=HYPERLINK(\"\"http://example.invalid\"\") Smith, Jr.\",");
        assertThat(row).contains("," + mal.getUsername() + ",'@risk,PRE_TEST,");
    }

    @Test
    @DisplayName("a player with no student profile, such as a teacher, has a blank name and section")
    void playerWithoutProfile() throws Exception {
        session(teacher, "CODE_CHALLENGES", "PRACTICE", DAY);

        Map<String, String> r = rows(download("/api/analytics/sessions.csv")).get(0);
        assertThat(r.get("Username")).isEqualTo(teacher.getUsername());
        assertThat(r.get("Name")).isEmpty();
        assertThat(r.get("Section")).isEmpty();
    }

    @Test
    @DisplayName("writes WPM the way the database shows it")
    void wpmAsStored() throws Exception {
        User ana = student("csv-ana-", "Ana", "Cruz", "BSIT-2A");
        Score fractional = session(ana, "BUG_SMASHER", "PRACTICE", DAY);
        fractional.setWpm(12.5);
        scoreRepository.save(fractional);
        session(ana, "BUG_SMASHER", "PRACTICE", DAY.plusMinutes(1));

        List<String> wpm = rows(download("/api/analytics/sessions.csv")).stream().map(r -> r.get("WPM")).toList();
        assertThat(wpm).containsExactly("12.5", "30");
    }

    @Test
    @DisplayName("with no sessions it is just the header")
    void emptyIsJustTheHeader() throws Exception {
        assertThat(download("/api/analytics/sessions.csv")).isEqualTo(HEADER + "\n");
    }

    @Test
    @DisplayName("drills.csv writes the same session's time the same day-first way")
    void drillsCsvUsesTheSameTimeFormat() throws Exception {
        User ana = student("csv-ana-", "Ana", "Cruz", "BSIT-2A");
        mockMvc.perform(post("/api/scores/SYNTAX_SAVER")
                        .contentType("application/json").content("""
                                {"score": 100, "accuracy": 75, "wpm": 0, "modeType": "PRE_TEST", "timeSpent": 2,
                                 "correctCount": 3, "totalCount": 4, "errorCount": 1,
                                 "drills": [{"itemId":"T2-01","cleared":true,"timeMs":2000}]}""")
                        .with(as(ana)))
                .andExpect(status().isOk());

        Map<String, String> drill = rows(download("/api/analytics/drills.csv")).get(0);
        Map<String, String> session = rows(download("/api/analytics/sessions.csv")).get(0);
        assertThat(drill.get("Submitted At")).matches("\\d{2}/\\d{2}/\\d{4} \\d{2}:\\d{2}:\\d{2}");
        assertThat(drill.get("Session")).isEqualTo(session.get("Session"));
        assertThat(drill.get("Submitted At")).isEqualTo(session.get("Submitted At"));
    }
}
