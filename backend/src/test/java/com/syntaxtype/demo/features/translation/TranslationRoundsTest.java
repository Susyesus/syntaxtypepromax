package com.syntaxtype.demo.features.translation;

import com.fasterxml.jackson.databind.JsonNode;
import com.syntaxtype.demo.core.enums.ContentBank;
import com.syntaxtype.demo.core.enums.ContentGame;
import com.syntaxtype.demo.core.enums.Role;
import com.syntaxtype.demo.features.gamecontent.entity.GameContent;
import com.syntaxtype.demo.features.gamecontent.repository.GameContentRepository;
import com.syntaxtype.demo.features.lesson.entity.Score;
import com.syntaxtype.demo.features.lesson.repository.DrillAttemptRepository;
import com.syntaxtype.demo.features.lesson.repository.ScoreRepository;
import com.syntaxtype.demo.features.translation.entity.TranslationAttempt;
import com.syntaxtype.demo.features.translation.entity.TranslationAttemptItem;
import com.syntaxtype.demo.features.translation.repository.TranslationAttemptItemRepository;
import com.syntaxtype.demo.features.translation.repository.TranslationAttemptRepository;
import com.syntaxtype.demo.features.translation.service.TranslationBank;
import com.syntaxtype.demo.features.translation.service.TranslationBank.Prompt;
import com.syntaxtype.demo.features.user.entity.User;
import com.syntaxtype.demo.features.user.repository.UserRepository;
import com.syntaxtype.demo.support.MutableClock;
import com.syntaxtype.demo.support.StudyProgress;
import com.syntaxtype.demo.support.TestAccounts;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Translation Terminal rounds through the API (SRS T3.1, SDD 3.1.4). */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(MutableClock.Config.class)
@DisplayName("Translation rounds")
class TranslationRoundsTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private MutableClock clock;
    @Autowired private UserRepository userRepository;
    @Autowired private ScoreRepository scoreRepository;
    @Autowired private DrillAttemptRepository drillAttemptRepository;
    @Autowired private TranslationAttemptRepository attemptRepository;
    @Autowired private TranslationAttemptItemRepository itemRepository;
    @Autowired private GameContentRepository gameContentRepository;
    @Autowired private TranslationBank bank;
    @Autowired private TransactionTemplate tx;

    private TranslationApi api;
    private User student;

    @BeforeEach
    void setUp() {
        cleanUp();
        api = new TranslationApi(mockMvc);
        student = account("tt-student", Role.STUDENT);
    }

    @AfterEach
    void cleanUp() {
        itemRepository.deleteAll();
        attemptRepository.deleteAll();
        drillAttemptRepository.deleteAll();
        scoreRepository.deleteAll();
        gameContentRepository.deleteAll();
    }

    private User account(String name, Role role) {
        User u = new User();
        u.setUsername(name + "-" + System.nanoTime());
        u.setEmail(u.getUsername() + "@example.invalid");
        u.setPassword("irrelevant");
        u.setUserRole(role);
        return TestAccounts.save(userRepository, u);
    }

    private Prompt builtIn(String id) {
        return java.util.stream.Stream.concat(bank.builtIn().practice().stream(), bank.builtIn().test().stream())
                .filter(p -> p.id().equals(id)).findFirst().orElseThrow();
    }

    private long startPractice(User player) throws Exception {
        StudyProgress.preTestTaken(scoreRepository, player, "CODE_CHALLENGES");
        return TranslationApi.body(api.start(player, "PRACTICE").andExpect(status().isOk())).get("attemptId").asLong();
    }

    /** Shows the prompt, waits, and answers it; returns the check's reply. */
    private JsonNode answer(User player, long attemptId, int position, String itemId, String answer) throws Exception {
        api.show(player, attemptId, position, itemId).andExpect(status().isOk());
        clock.advance(Duration.ofSeconds(4));
        return TranslationApi.body(api.check(player, attemptId, position, itemId, answer, false)
                .andExpect(status().isOk()));
    }

    private TranslationAttemptItem item(long attemptId, int position) {
        return tx.execute(s -> {
            TranslationAttempt a = attemptRepository.findById(attemptId).orElseThrow();
            return itemRepository.findByAttemptAndPosition(a, position).orElseThrow();
        });
    }

    @Nested
    @DisplayName("starting")
    class Starting {

        @Test
        @DisplayName("a Pre-Test gives the 16-prompt set in id order, its label, the time limit and no answers")
        void preTest() throws Exception {
            JsonNode round = TranslationApi.body(api.start(student, "PRE_TEST").andExpect(status().isOk()));
            List<Prompt> set = TranslationBank.testSet(bank.builtIn().test());

            assertThat(round.get("mode").asText()).isEqualTo("PRE_TEST");
            assertThat(round.get("timeLimitSeconds").asInt()).isEqualTo(20);
            assertThat(round.get("testSet").asText()).isEqualTo(TranslationBank.testSetLabel(set));
            List<String> ids = new ArrayList<>();
            round.get("prompts").forEach(p -> {
                ids.add(p.get("id").asText());
                assertThat(p.has("solution")).isFalse();
                assertThat(p.has("acceptedVariants")).isFalse();
                assertThat(p.get("prompt").asText()).isNotBlank();
            });
            assertThat(ids).containsExactlyInAnyOrderElementsOf(set.stream().map(Prompt::id).toList())
                    .isSorted();
        }

        @Test
        @DisplayName("Practice gives the whole Practice bank, with damage for the game")
        void practice() throws Exception {
            StudyProgress.preTestTaken(scoreRepository, student, "CODE_CHALLENGES");
            api.start(student, "PRACTICE").andExpect(status().isOk())
                    .andExpect(jsonPath("$.prompts.length()").value(32))
                    .andExpect(jsonPath("$.testSet").doesNotExist())
                    .andExpect(jsonPath("$.prompts[0].damage").isNumber());
        }

        @Test
        @DisplayName("is refused with the study order's 409 when the round couldn't be saved")
        void studyOrder() throws Exception {
            api.start(student, "PRACTICE").andExpect(status().isConflict());
            api.start(student, "POST_TEST").andExpect(status().isConflict());
            StudyProgress.preTestTaken(scoreRepository, student, "CODE_CHALLENGES");
            api.start(student, "PRE_TEST").andExpect(status().isConflict());
        }

        @Test
        @DisplayName("isn't held to the order for teachers, who try the tests")
        void staff() throws Exception {
            api.start(account("tt-teacher", Role.TEACHER), "POST_TEST").andExpect(status().isOk());
        }

        @Test
        @DisplayName("needs a known mode")
        void badMode() throws Exception {
            api.start(student, "WARMUP").andExpect(status().isBadRequest());
        }
    }

    @Nested
    @DisplayName("checking an answer")
    class Checking {

        @Test
        @DisplayName("marks a right answer correct and records it with the time taken")
        void correct() throws Exception {
            long id = startPractice(student);
            JsonNode reply = answer(student, id, 0, "P2-01", "int lives=3;");

            assertThat(reply.get("isCorrect").asBoolean()).isTrue();
            assertThat(reply.get("feedbackText").isNull()).isTrue();
            assertThat(reply.get("mismatchedTokens")).isEmpty();
            TranslationAttemptItem row = item(id, 0);
            assertThat(row.getResult()).isEqualTo(TranslationAttemptItem.Result.CORRECT);
            assertThat(row.getElapsedMs()).isEqualTo(4000);
            assertThat(row.getSubmittedAnswer()).isEqualTo("int lives=3;");
            assertThat(row.getNormalisedAnswer()).isEqualTo("int lives = 3 ;");
            assertThat(row.getMatchedAnswer()).isZero();
            assertThat(row.getPrompt()).isEqualTo(builtIn("P2-01").prompt());
            assertThat(row.getTopic()).isEqualTo("basics");
        }

        @Test
        @DisplayName("accepts a listed variant and records which")
        void variant() throws Exception {
            long id = startPractice(student);
            assertThat(answer(student, id, 0, "P2-18", "++count;").get("isCorrect").asBoolean()).isTrue();
            assertThat(item(id, 0).getMatchedAnswer()).isEqualTo(1);
        }

        @Test
        @DisplayName("explains a wrong answer in Practice, pointing at the first wrong token")
        void practiceFeedback() throws Exception {
            long id = startPractice(student);
            JsonNode reply = answer(student, id, 0, "P2-09", "if (lives = 0)");

            assertThat(reply.get("isCorrect").asBoolean()).isFalse();
            assertThat(reply.get("timedOut").asBoolean()).isFalse();
            assertThat(reply.get("feedbackText").asText()).isEqualTo("Use `==` to compare. A single `=` stores a value.");
            JsonNode m = reply.get("mismatchedTokens").get(0);
            assertThat(m.get("index").asInt()).isEqualTo(3);
            assertThat(m.get("start").asInt()).isEqualTo(10);
            assertThat(m.get("end").asInt()).isEqualTo(11);
            assertThat(m.get("found").asText()).isEqualTo("=");
            assertThat(m.get("expected").asText()).isEqualTo("==");
        }

        @Test
        @DisplayName("gives no feedback in a test, and still records the wrong token")
        void testHasNoFeedback() throws Exception {
            JsonNode round = TranslationApi.body(api.start(student, "PRE_TEST"));
            long id = round.get("attemptId").asLong();
            String itemId = round.get("prompts").get(0).get("id").asText();
            JsonNode reply = answer(student, id, 0, itemId, "nonsense");

            assertThat(reply.get("isCorrect").asBoolean()).isFalse();
            assertThat(reply.get("feedbackText").isNull()).isTrue();
            assertThat(reply.get("mismatchedTokens")).isEmpty();
            assertThat(item(id, 0).getMismatchIndex()).isZero();
            assertThat(item(id, 0).getFeedbackText()).isNotBlank();
        }

        @Test
        @DisplayName("counts an answer the game sends when its timer ran out as timed out, even if right")
        void timedOutFlag() throws Exception {
            long id = startPractice(student);
            api.show(student, id, 0, "P2-01").andExpect(status().isOk());
            clock.advance(Duration.ofSeconds(20));
            JsonNode reply = TranslationApi.body(api.check(student, id, 0, "P2-01", "int lives = 3;", true));

            assertThat(reply.get("isCorrect").asBoolean()).isFalse();
            assertThat(reply.get("timedOut").asBoolean()).isTrue();
            assertThat(reply.get("feedbackText").asText())
                    .isEqualTo("Time's up: your answer was right, but it came after the 20 seconds.");
            assertThat(item(id, 0).getResult()).isEqualTo(TranslationAttemptItem.Result.TIMED_OUT);
            assertThat(item(id, 0).getMatchedAnswer()).isZero();
        }

        @Test
        @DisplayName("enforces the 20 seconds by the server's clock, with 5 seconds for the network")
        void serverTimeLimit() throws Exception {
            long id = startPractice(student);
            api.show(student, id, 0, "P2-01").andExpect(status().isOk());
            clock.advance(Duration.ofSeconds(25));
            assertThat(TranslationApi.body(api.check(student, id, 0, "P2-01", "int lives = 3;", false))
                    .get("isCorrect").asBoolean()).isTrue();

            api.show(student, id, 1, "P2-02").andExpect(status().isOk());
            clock.advance(Duration.ofMillis(25_001));
            JsonNode late = TranslationApi.body(api.check(student, id, 1, "P2-02", "float height = 1.5;", false));
            assertThat(late.get("isCorrect").asBoolean()).isFalse();
            assertThat(late.get("timedOut").asBoolean()).isTrue();
        }

        @Test
        @DisplayName("gives a repeat the first reply and keeps the first answer")
        void repeat() throws Exception {
            long id = startPractice(student);
            answer(student, id, 0, "P2-01", "int lives = 4;");
            JsonNode again = TranslationApi.body(api.check(student, id, 0, "P2-01", "int lives = 3;", false)
                    .andExpect(status().isOk()));

            assertThat(again.get("isCorrect").asBoolean()).isFalse();
            assertThat(again.get("mismatchedTokens").get(0).get("expected").asText()).isEqualTo("3");
            assertThat(item(id, 0).getSubmittedAnswer()).isEqualTo("int lives = 4;");
        }

        @Test
        @DisplayName("refuses an answer over 500 characters")
        void tooLong() throws Exception {
            long id = startPractice(student);
            api.show(student, id, 0, "P2-01");
            api.check(student, id, 0, "P2-01", "x".repeat(501), false).andExpect(status().isBadRequest());
            assertThat(item(id, 0).getCheckedAt()).isNull();
        }
    }

    @Nested
    @DisplayName("binds every answer to its prompt")
    class Binding {

        @Test
        @DisplayName("an answer for another prompt than the one shown is refused")
        void otherPrompt() throws Exception {
            long id = startPractice(student);
            api.show(student, id, 0, "P2-01");
            api.check(student, id, 0, "P2-02", "int lives = 3;", false).andExpect(status().isConflict());
        }

        @Test
        @DisplayName("an answer before its prompt is shown is refused")
        void notShown() throws Exception {
            long id = startPractice(student);
            api.check(student, id, 0, "P2-01", "int lives = 3;", false).andExpect(status().isConflict());
        }

        @Test
        @DisplayName("prompts are shown in order, one at a time")
        void order() throws Exception {
            long id = startPractice(student);
            api.show(student, id, 1, "P2-01").andExpect(status().isConflict());
            api.show(student, id, 0, "P2-01").andExpect(status().isOk());
            api.show(student, id, 0, "P2-01").andExpect(status().isOk());
            api.show(student, id, 0, "P2-02").andExpect(status().isConflict());
            api.show(student, id, 1, "P2-02").andExpect(status().isConflict());
            api.check(student, id, 0, "P2-01", "x", false);
            api.show(student, id, 1, "P2-02").andExpect(status().isOk());
        }

        @Test
        @DisplayName("a Practice round can repeat a prompt")
        void practiceRepeats() throws Exception {
            long id = startPractice(student);
            answer(student, id, 0, "P2-01", "int lives = 3;");
            api.show(student, id, 1, "P2-01").andExpect(status().isOk());
        }

        @Test
        @DisplayName("a prompt outside the bank is refused")
        void unknownPrompt() throws Exception {
            long id = startPractice(student);
            api.show(student, id, 0, "T2-01").andExpect(status().isConflict());
            api.show(student, id, -1, "P2-01").andExpect(status().isBadRequest());
            api.show(student, id, 0, " ").andExpect(status().isBadRequest());
            api.show(student, id, 0, "x".repeat(65)).andExpect(status().isBadRequest());
        }

        @Test
        @DisplayName("a test shows only its own prompts, each once, and no more than 16")
        void testPrompts() throws Exception {
            JsonNode round = TranslationApi.body(api.start(student, "PRE_TEST"));
            long id = round.get("attemptId").asLong();
            String first = round.get("prompts").get(0).get("id").asText();
            String notInSet = bank.builtIn().test().stream().map(Prompt::id)
                    .filter(pid -> !round.toString().contains("\"" + pid + "\"")).findFirst().orElseThrow();

            api.show(student, id, 0, notInSet).andExpect(status().isBadRequest());
            answer(student, id, 0, first, "x");
            api.show(student, id, 1, first).andExpect(status().isConflict());
            api.show(student, id, 16, first).andExpect(status().isBadRequest());
        }

        @Test
        @DisplayName("another player's round is not found")
        void ownership() throws Exception {
            long id = startPractice(student);
            User other = account("tt-other", Role.STUDENT);
            api.show(other, id, 0, "P2-01").andExpect(status().isNotFound());
            api.show(student, id, 0, "P2-01");
            api.check(other, id, 0, "P2-01", "x", false).andExpect(status().isNotFound());
        }
    }

    @Nested
    @DisplayName("saving the session")
    class Saving {

        /** Plays a whole Pre-Test, right on the first `right` prompts and wrong on the rest, 4 s each. */
        private long playPreTest(int right) throws Exception {
            JsonNode round = TranslationApi.body(api.start(student, "PRE_TEST"));
            long id = round.get("attemptId").asLong();
            JsonNode prompts = round.get("prompts");
            for (int i = 0; i < prompts.size(); i++) {
                String pid = prompts.get(i).get("id").asText();
                answer(student, id, i, pid, i < right ? builtIn(pid).solution() : "wrong");
            }
            return id;
        }

        private Map<String, Object> submission(long attemptId, String mode) {
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("score", 90);
            body.put("accuracy", 100);
            body.put("wpm", 0);
            body.put("modeType", mode);
            body.put("correctCount", 16);
            body.put("errorCount", 0);
            body.put("totalCount", 16);
            body.put("timeSpent", 1);
            body.put("testSet", "translation-forged00");
            body.put("translationAttemptId", attemptId);
            return body;
        }

        @Test
        @DisplayName("takes the counts, time, accuracy and test set from the checked answers")
        void serverNumbers() throws Exception {
            long id = playPreTest(10);
            api.save(student, submission(id, "PRE_TEST")).andExpect(status().isOk());

            Score saved = scoreRepository.findAll().get(0);
            assertThat(saved.getCorrectCount()).isEqualTo(10);
            assertThat(saved.getErrorCount()).isEqualTo(6);
            assertThat(saved.getTotalCount()).isEqualTo(16);
            assertThat(saved.getTimeInSeconds()).isEqualTo(64);
            assertThat(saved.getAccuracy()).isEqualTo(63);
            assertThat(saved.getTestSet())
                    .isEqualTo(TranslationBank.testSetLabel(TranslationBank.testSet(bank.builtIn().test())));
            assertThat(saved.getScore()).isEqualTo(90);

            TranslationAttempt round = tx.execute(s -> {
                TranslationAttempt a = attemptRepository.findById(id).orElseThrow();
                a.getScore().getId();
                return a;
            });
            assertThat(round.getScore().getId()).isEqualTo(saved.getId());
            assertThat(round.getCompletedAt()).isNotNull();
        }

        @Test
        @DisplayName("counts a timed-out prompt as 20 seconds")
        void timeCap() throws Exception {
            long id = startPractice(student);
            api.show(student, id, 0, "P2-01");
            clock.advance(Duration.ofSeconds(40));
            api.check(student, id, 0, "P2-01", "", true);
            Map<String, Object> body = submission(id, "PRACTICE");
            api.save(student, body).andExpect(status().isOk());

            Score saved = scoreRepository.findAll().stream().filter(s -> "PRACTICE".equals(s.getModeType()))
                    .findFirst().orElseThrow();
            assertThat(saved.getTimeInSeconds()).isEqualTo(20);
            assertThat(saved.getCorrectCount()).isZero();
            assertThat(saved.getTotalCount()).isEqualTo(1);
            assertThat(saved.getTestSet()).isNull();
        }

        @Test
        @DisplayName("then closes the round to more prompts, answers and saves")
        void closed() throws Exception {
            long id = playPreTest(16);
            api.save(student, submission(id, "PRE_TEST")).andExpect(status().isOk());

            api.show(student, id, 0, "T2-01").andExpect(status().isConflict());
            Map<String, Object> again = submission(id, "PRE_TEST");
            again.put("submissionId", "another-session-0001");
            api.save(student, again).andExpect(status().isConflict());
            assertThat(scoreRepository.count()).isEqualTo(1);
        }

        @Test
        @DisplayName("saves a Practice round once, though Practice can be saved many times")
        void practiceOnce() throws Exception {
            long id = startPractice(student);
            answer(student, id, 0, "P2-01", "int lives = 3;");
            api.save(student, submission(id, "PRACTICE")).andExpect(status().isOk());

            Map<String, Object> again = submission(id, "PRACTICE");
            again.put("submissionId", "another-session-0002");
            api.save(student, again).andExpect(status().isConflict());
            assertThat(scoreRepository.findAll()).filteredOn(s -> "PRACTICE".equals(s.getModeType())).hasSize(1);
        }

        @Test
        @DisplayName("refuses a finished round saved as another mode, even for staff, whom the study order doesn't hold")
        void otherModeForStaff() throws Exception {
            User teacher = account("tt-teacher", Role.TEACHER);
            long id = TranslationApi.body(api.start(teacher, "PRACTICE").andExpect(status().isOk())).get("attemptId").asLong();
            answer(teacher, id, 0, "P2-01", "int lives = 3;");

            api.save(teacher, submission(id, "PRE_TEST")).andExpect(status().isBadRequest());
            api.save(teacher, submission(id, "POST_TEST")).andExpect(status().isBadRequest());
            assertThat(scoreRepository.count()).isZero();
        }

        @Test
        @DisplayName("refuses an unfinished test, the wrong mode, an unknown round and someone else's")
        void refused() throws Exception {
            JsonNode round = TranslationApi.body(api.start(student, "PRE_TEST"));
            long id = round.get("attemptId").asLong();
            answer(student, id, 0, round.get("prompts").get(0).get("id").asText(), "x");

            api.save(student, submission(id, "PRE_TEST")).andExpect(status().isBadRequest());
            api.save(student, submission(id, "POST_TEST")).andExpect(status().isBadRequest());
            api.save(student, submission(id + 1000, "PRE_TEST")).andExpect(status().isBadRequest());
            api.save(account("tt-thief", Role.STUDENT), submission(id, "PRE_TEST")).andExpect(status().isBadRequest());
            assertThat(scoreRepository.count()).isZero();
        }

        @Test
        @DisplayName("refuses a round with no answers, or one still waiting for an answer")
        void unanswered() throws Exception {
            long id = startPractice(student);
            api.save(student, submission(id, "PRACTICE")).andExpect(status().isBadRequest());
            answer(student, id, 0, "P2-01", "x");
            api.show(student, id, 1, "P2-02");
            api.save(student, submission(id, "PRACTICE")).andExpect(status().isBadRequest());
        }

        @Test
        @DisplayName("still saves a session without a round as before, for games already open in a browser")
        void withoutRound() throws Exception {
            Map<String, Object> body = submission(0, "PRE_TEST");
            body.remove("translationAttemptId");
            body.put("testSet", "translation-13922911");
            api.save(student, body).andExpect(status().isOk());

            Score saved = scoreRepository.findAll().get(0);
            assertThat(saved.getCorrectCount()).isEqualTo(16);
            assertThat(saved.getTestSet()).isEqualTo("translation-13922911");
        }
    }

    @Nested
    @DisplayName("with faculty prompts")
    class FacultyBank {

        private void author(ContentBank which, int count, String prefix) {
            for (int i = 0; i < count; i++) {
                GameContent c = new GameContent();
                c.setGame(ContentGame.TRANSLATION);
                c.setBank(which);
                c.setItemType("PROMPT");
                c.setExternalId(prefix + i);
                c.setTopic(TranslationBank.TOPICS.get(i % 4));
                c.setDifficulty(i % 2 == 0 ? "easy" : "medium");
                c.setPayload("{\"prompt\":\"Set n to " + i + ".\",\"solution\":\"n = " + i + ";\","
                        + "\"acceptedVariants\":[\"n=" + i + "+0;\"],\"damage\":12}");
                c.setActive(true);
                gameContentRepository.save(c);
            }
        }

        @Test
        @DisplayName("checks against them once both banks have 10")
        void usesDatabase() throws Exception {
            author(ContentBank.PRACTICE, 10, "FP-");
            author(ContentBank.TEST, 10, "FT-");
            long id = startPractice(student);
            assertThat(attemptRepository.findById(id).orElseThrow().getBankSource()).isEqualTo("DATABASE");

            assertThat(answer(student, id, 0, "FP-3", "n = 3;").get("isCorrect").asBoolean()).isTrue();
            assertThat(answer(student, id, 1, "FP-4", "n = 4 + 0;").get("isCorrect").asBoolean()).isTrue();
            api.show(student, id, 2, "P2-01").andExpect(status().isConflict());
        }

        @Test
        @DisplayName("leaves out broken rows, and keeps the built-in banks while a bank is short")
        void tooFew() throws Exception {
            author(ContentBank.PRACTICE, 10, "FP-");
            author(ContentBank.TEST, 9, "FT-");
            GameContent broken = new GameContent();
            broken.setGame(ContentGame.TRANSLATION);
            broken.setBank(ContentBank.TEST);
            broken.setItemType("PROMPT");
            broken.setPayload("{not json");
            broken.setActive(true);
            gameContentRepository.save(broken);

            assertThat(bank.current().source()).isEqualTo(TranslationBank.Source.BUILT_IN);
            long id = startPractice(student);
            assertThat(answer(student, id, 0, "P2-01", "int lives = 3;").get("isCorrect").asBoolean()).isTrue();
        }
    }
}
