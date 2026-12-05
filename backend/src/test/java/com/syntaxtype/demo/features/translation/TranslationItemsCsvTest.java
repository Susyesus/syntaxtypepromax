package com.syntaxtype.demo.features.translation;

import com.fasterxml.jackson.databind.JsonNode;
import com.syntaxtype.demo.core.enums.Role;
import com.syntaxtype.demo.features.lesson.entity.Score;
import com.syntaxtype.demo.features.lesson.repository.ScoreRepository;
import com.syntaxtype.demo.features.translation.repository.TranslationAttemptItemRepository;
import com.syntaxtype.demo.features.translation.repository.TranslationAttemptRepository;
import com.syntaxtype.demo.features.user.entity.User;
import com.syntaxtype.demo.features.user.repository.UserRepository;
import com.syntaxtype.demo.support.MutableClock;
import com.syntaxtype.demo.support.StudyProgress;
import com.syntaxtype.demo.support.TestAccounts;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Duration;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** translation_items.csv: one row per Translation prompt shown, with the answer checked for it (SRS T3.1 step 8). */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(MutableClock.Config.class)
@DisplayName("translation-items.csv")
class TranslationItemsCsvTest {

    private static final String HEADER = "Name,Username,Section,Mode,Session,Session No,Submitted At,Round,"
            + "Round Started At,Bank,Test Set,Position,Prompt Id,Topic,Difficulty,Prompt,Shown At,Answered At,"
            + "Time (ms),Result,Submitted Answer,Normalised Answer,Matched Answer,Wrong Token No,Found,Expected";

    @Autowired private MockMvc mockMvc;
    @Autowired private MutableClock clock;
    @Autowired private UserRepository userRepository;
    @Autowired private ScoreRepository scoreRepository;
    @Autowired private com.syntaxtype.demo.features.lesson.repository.DrillAttemptRepository drillAttemptRepository;
    @Autowired private TranslationAttemptRepository attemptRepository;
    @Autowired private TranslationAttemptItemRepository itemRepository;

    private TranslationApi api;

    @BeforeEach
    void setUp() {
        cleanUp();
        api = new TranslationApi(mockMvc);
    }

    @AfterEach
    void cleanUp() {
        itemRepository.deleteAll();
        attemptRepository.deleteAll();
        drillAttemptRepository.deleteAll();
        scoreRepository.deleteAll();
    }

    private User account(String prefix, Role role) {
        User u = new User();
        u.setUsername(prefix + System.nanoTime());
        u.setEmail(u.getUsername() + "@example.invalid");
        u.setPassword("irrelevant");
        u.setUserRole(role);
        return TestAccounts.save(userRepository, u);
    }

    private void answer(User player, long id, int position, String itemId, String answer) throws Exception {
        api.show(player, id, position, itemId).andExpect(status().isOk());
        clock.advance(Duration.ofSeconds(4));
        api.check(player, id, position, itemId, answer, false).andExpect(status().isOk());
    }

    private static String time(java.time.Instant at) {
        return DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm:ss")
                .format(LocalDateTime.ofInstant(at, ZoneId.systemDefault()));
    }

    @Test
    @DisplayName("lists every checked answer, with its session when the round was saved")
    void rows() throws Exception {
        User saver = account("tt-csv-saver-", Role.STUDENT);
        StudyProgress.preTestTaken(scoreRepository, saver, "CODE_CHALLENGES");
        java.time.Instant started = clock.instant();
        long practice = TranslationApi.body(api.start(saver, "PRACTICE")).get("attemptId").asLong();
        java.time.Instant firstShown = clock.instant();
        answer(saver, practice, 0, "P2-01", "int lives=3;");
        answer(saver, practice, 1, "P2-09", "if (lives = 0)");
        answer(saver, practice, 2, "P2-18", "=1+1");
        api.show(saver, practice, 3, "P2-02").andExpect(status().isOk());
        clock.advance(Duration.ofSeconds(26));
        api.check(saver, practice, 3, "P2-02", "float height = 1.5;", false).andExpect(status().isOk());
        Map<String, Object> save = new LinkedHashMap<>();
        save.put("score", 40);
        save.put("modeType", "PRACTICE");
        save.put("translationAttemptId", practice);
        api.save(saver, save).andExpect(status().isOk());
        Score session = scoreRepository.findAll().stream().filter(s -> "PRACTICE".equals(s.getModeType()))
                .findFirst().orElseThrow();

        User leaver = account("tt-csv-leaver-", Role.STUDENT);
        JsonNode test = TranslationApi.body(api.start(leaver, "PRE_TEST"));
        long abandoned = test.get("attemptId").asLong();
        answer(leaver, abandoned, 0, test.get("prompts").get(0).get("id").asText(), "x");

        String csv = mockMvc.perform(get("/api/analytics/translation-items.csv")
                        .with(TranslationApi.as(account("tt-csv-teacher-", Role.TEACHER))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        List<Map<String, String>> rows = rows(csv);

        assertThat(csv.split("\n")[0]).isEqualTo(HEADER);
        assertThat(rows).hasSize(5);

        Map<String, String> right = rows.get(0);
        assertThat(right).containsEntry("Username", saver.getUsername())
                .containsEntry("Mode", "PRACTICE")
                .containsEntry("Session", session.getId().toString())
                .containsEntry("Session No", "1")
                .containsEntry("Round", Long.toString(practice))
                .containsEntry("Round Started At", time(started))
                .containsEntry("Bank", "built-in")
                .containsEntry("Test Set", "")
                .containsEntry("Position", "1")
                .containsEntry("Prompt Id", "P2-01")
                .containsEntry("Topic", "basics")
                .containsEntry("Difficulty", "easy")
                .containsEntry("Prompt", "Declare an int named lives equal to 3.")
                .containsEntry("Shown At", time(firstShown))
                .containsEntry("Answered At", time(firstShown.plusSeconds(4)))
                .containsEntry("Time (ms)", "4000")
                .containsEntry("Result", "correct")
                .containsEntry("Submitted Answer", "int lives=3;")
                .containsEntry("Normalised Answer", "int lives = 3 ;")
                .containsEntry("Matched Answer", "expected")
                .containsEntry("Wrong Token No", "")
                .containsEntry("Found", "");

        assertThat(rows.get(1)).containsEntry("Result", "wrong")
                .containsEntry("Wrong Token No", "4")
                .containsEntry("Found", "'=")
                .containsEntry("Expected", "'==")
                .containsEntry("Matched Answer", "");

        assertThat(rows.get(2)).as("answers typed by students can't run as formulas")
                .containsEntry("Submitted Answer", "'=1+1")
                .containsEntry("Normalised Answer", "'= 1 + 1")
                .containsEntry("Found", "'=")
                .containsEntry("Expected", "count");

        assertThat(rows.get(3)).as("right, but after the time limit by the server's clock")
                .containsEntry("Result", "timed out")
                .containsEntry("Time (ms)", "26000")
                .containsEntry("Matched Answer", "expected");

        Map<String, String> left = rows.get(4);
        assertThat(left).containsEntry("Username", leaver.getUsername())
                .containsEntry("Mode", "PRE_TEST")
                .containsEntry("Session", "")
                .containsEntry("Session No", "")
                .containsEntry("Submitted At", "")
                .containsEntry("Result", "wrong");
        assertThat(left.get("Test Set")).startsWith("translation-");
    }

    @Test
    @DisplayName("is for staff only")
    void staffOnly() throws Exception {
        mockMvc.perform(get("/api/analytics/translation-items.csv")
                        .with(TranslationApi.as(account("tt-csv-student-", Role.STUDENT))))
                .andExpect(status().isForbidden());
    }

    /** Rows as column → cell, for rows without quoted cells. */
    private static List<Map<String, String>> rows(String csv) {
        String[] lines = csv.split("\n");
        String[] header = lines[0].split(",", -1);
        List<Map<String, String>> out = new ArrayList<>();
        for (int i = 1; i < lines.length; i++) {
            assertThat(lines[i]).doesNotContain("\"");
            String[] cells = lines[i].split(",", -1);
            assertThat(cells).hasSameSizeAs(header);
            Map<String, String> row = new LinkedHashMap<>();
            for (int c = 0; c < header.length; c++) row.put(header[c], cells[c]);
            out.add(row);
        }
        return out;
    }
}
