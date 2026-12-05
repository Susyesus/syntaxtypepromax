package com.syntaxtype.demo.features.classroom;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jayway.jsonpath.JsonPath;
import com.syntaxtype.demo.core.enums.Role;
import com.syntaxtype.demo.core.security.CustomUserDetails;
import com.syntaxtype.demo.core.util.CsvExport;
import com.syntaxtype.demo.features.classroom.entity.ClassChallengeAnswer;
import com.syntaxtype.demo.features.classroom.entity.ClassChallengeAttempt;
import com.syntaxtype.demo.features.classroom.repository.ClassChallengeAnswerRepository;
import com.syntaxtype.demo.features.classroom.repository.ClassChallengeAttemptRepository;
import com.syntaxtype.demo.features.classroom.repository.ClassChallengeRepository;
import com.syntaxtype.demo.features.translation.entity.CheckedAnswer;
import com.syntaxtype.demo.features.user.entity.User;
import com.syntaxtype.demo.features.user.repository.StudentRepository;
import com.syntaxtype.demo.features.user.repository.UserRepository;
import com.syntaxtype.demo.support.MutableClock;
import com.syntaxtype.demo.support.TestAccounts;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Translation class challenges played against the server: the student is shown
 * one question at a time, the server judges each answer against the teacher's
 * solution and accepted answers, and keeps the round's score as it goes.
 * Everything runs through the real endpoints, with the server's clock moved by
 * hand so time limits and points are exact.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(MutableClock.Config.class)
@DisplayName("Class challenge rounds")
class ClassChallengeRoundsTest {

    private static final String FIRST_RIGHT = "count++;";
    private static final String SECOND_RIGHT = "if (lives == 0)";
    private static final String SECOND_WRONG = "if (lives = 0)";

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private MutableClock clock;
    @Autowired private UserRepository userRepository;
    @Autowired private ClassChallengeAttemptRepository attemptRepository;
    @Autowired private ClassChallengeAnswerRepository answerRepository;
    @Autowired private ClassChallengeRepository challengeRepository;
    @Autowired private StudentRepository studentRepository;

    private User teacher;
    private User otherTeacher;
    private User student;
    private User classmate;
    private User outsider;
    private User admin;
    private long classId;
    private long otherClassId;

    // ── fixtures ──────────────────────────────────────────────────────────

    @BeforeEach
    void setUp() throws Exception {
        teacher = user(Role.TEACHER);
        otherTeacher = user(Role.TEACHER);
        student = user(Role.STUDENT);
        classmate = user(Role.STUDENT);
        outsider = user(Role.STUDENT);
        admin = user(Role.ADMIN);

        JsonNode created = body(send(post("/api/classes"), teacher, Map.of("name", "Section A")));
        classId = created.get("classroomId").asLong();
        otherClassId = body(send(post("/api/classes"), otherTeacher, Map.of("name", "Section B")))
                .get("classroomId").asLong();
        for (User joiner : List.of(student, classmate)) {
            send(post("/api/classes/join"), joiner, Map.of("classCode", created.get("classCode").asText()))
                    .andExpect(status().isOk());
        }
    }

    private User user(Role role) {
        User u = new User();
        u.setUsername("round-" + role.name().toLowerCase() + "-" + System.nanoTime());
        u.setEmail(u.getUsername() + "@example.invalid");
        u.setPassword("irrelevant");
        u.setUserRole(role);
        return TestAccounts.save(userRepository, u);
    }

    private static RequestPostProcessor as(User user) {
        CustomUserDetails principal = new CustomUserDetails(user);
        return authentication(new UsernamePasswordAuthenticationToken(principal, "n/a", principal.getAuthorities()));
    }

    private ResultActions send(MockHttpServletRequestBuilder request, User who, Object body) throws Exception {
        request.with(as(who));
        if (body != null) {
            request.contentType(APPLICATION_JSON).content(objectMapper.writeValueAsString(body));
        }
        return mockMvc.perform(request);
    }

    private JsonNode body(ResultActions result) throws Exception {
        return objectMapper.readTree(result.andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private static Map<String, Object> question(String prompt, String solution) {
        Map<String, Object> item = new HashMap<>();
        item.put("prompt", prompt);
        item.put("solution", solution);
        return item;
    }

    private static List<Map<String, Object>> twoQuestions() {
        Map<String, Object> first = question("Add one to count.", FIRST_RIGHT);
        first.put("acceptedVariants", List.of("++count;"));
        first.put("difficulty", "easy");
        first.put("topic", "operators");
        return List.of(first, question("Check whether lives is zero.", SECOND_RIGHT));
    }

    private static Map<String, Object> translation(Integer maxAttempts, List<Map<String, Object>> items) {
        Map<String, Object> body = new HashMap<>();
        body.put("game", "TRANSLATION");
        body.put("title", "Operators");
        body.put("visible", true);
        body.put("maxAttempts", maxAttempts);
        body.put("items", items);
        return body;
    }

    private static Map<String, Object> sniper() {
        return Map.of("game", "SNIPER", "title", "Semicolons", "visible", true,
                "items", List.of(Map.of("title", "Declare", "code", "int x = 5_", "answers", List.of(";"))));
    }

    private long create(Map<String, Object> body) throws Exception {
        return body(send(post("/api/classes/" + classId + "/challenges"), teacher, body)).get("challengeId").asLong();
    }

    private long challenge(Integer maxAttempts) throws Exception {
        return create(translation(maxAttempts, twoQuestions()));
    }

    private ResultActions update(long id, Map<String, Object> body) throws Exception {
        return send(put("/api/classes/" + classId + "/challenges/" + id), teacher, body);
    }

    private ResultActions start(User who, long id) throws Exception {
        return send(post("/api/class-challenges/" + id + "/rounds"), who, null);
    }

    private JsonNode started(User who, long id) throws Exception {
        return body(start(who, id));
    }

    private long round(User who, long id) throws Exception {
        return started(who, id).get("attemptId").asLong();
    }

    private ResultActions show(User who, long id, long round, int position) throws Exception {
        return send(post("/api/class-challenges/" + id + "/rounds/" + round + "/items/" + position), who, null);
    }

    private ResultActions check(User who, long id, long round, int position, String answer, Boolean timedOut)
            throws Exception {
        Map<String, Object> request = new HashMap<>();
        request.put("studentAnswer", answer);
        request.put("timedOut", timedOut);
        return send(post("/api/class-challenges/" + id + "/rounds/" + round + "/items/" + position + "/check"),
                who, request);
    }

    /** Shows the question, takes four seconds, and answers it. */
    private JsonNode answer(User who, long id, long round, int position, String answer) throws Exception {
        show(who, id, round, position).andExpect(status().isOk());
        clock.advance(Duration.ofSeconds(4));
        return body(check(who, id, round, position, answer, false));
    }

    private JsonNode finish(User who, long id, long round) throws Exception {
        answer(who, id, round, 0, FIRST_RIGHT);
        return answer(who, id, round, 1, SECOND_WRONG);
    }

    private ResultActions oldPageSave(User who, long id) throws Exception {
        return send(post("/api/class-challenges/" + id + "/attempts"), who,
                Map.of("score", 120, "correctCount", 2, "totalCount", 2, "accuracy", 100, "durationSeconds", 30));
    }

    /** A Translation attempt the old page graded and saved itself, as the rows from before rounds are. */
    private long legacyAttempt(User who, long id) {
        ClassChallengeAttempt attempt = new ClassChallengeAttempt();
        attempt.setChallenge(challengeRepository.findById(id).orElseThrow());
        attempt.setStudent(studentRepository.findByUser_UserId(who.getUserId()).orElseThrow());
        attempt.setScore(120);
        attempt.setCorrectCount(2);
        attempt.setTotalCount(2);
        attempt.setAccuracy(100);
        attempt.setDurationSeconds(30);
        return attemptRepository.save(attempt).getAttemptId();
    }

    private ClassChallengeAnswer stored(long round, int position) {
        return answerRepository.findAll().stream()
                .filter(a -> a.getAttempt().getAttemptId() == round && a.getPosition() == position)
                .findFirst().orElseThrow();
    }

    private ClassChallengeAttempt storedRound(long round) {
        return attemptRepository.findById(round).orElseThrow();
    }

    private JsonNode studentView(long id) throws Exception {
        return body(send(get("/api/class-challenges/" + id), student, null));
    }

    // ── starting ──────────────────────────────────────────────────────────

    @Nested
    @DisplayName("starting a round")
    class Starting {

        @Test
        @DisplayName("uses an attempt and hands over the questions without their answers")
        void usesAnAttempt() throws Exception {
            long id = challenge(2);
            ResultActions result = start(student, id).andExpect(status().isOk());
            String raw = result.andReturn().getResponse().getContentAsString();
            JsonNode round = objectMapper.readTree(raw);

            assertThat(round.get("resumed").asBoolean()).isFalse();
            assertThat(round.get("challengeId").asLong()).isEqualTo(id);
            assertThat(round.get("attemptsUsed").asLong()).isEqualTo(1);
            assertThat(round.get("attemptsRemaining").asLong()).isEqualTo(1);
            assertThat(round.get("score").asInt()).isZero();
            assertThat(round.get("answered")).isEmpty();
            JsonNode first = round.get("questions").get(0);
            assertThat(first.get("position").asInt()).isZero();
            assertThat(first.get("prompt").asText()).isEqualTo("Add one to count.");
            assertThat(first.get("topic").asText()).isEqualTo("operators");
            assertThat(first.get("difficulty").asText()).isEqualTo("easy");
            assertThat(first.get("timeLimitSeconds").asInt()).isEqualTo(20);
            assertThat(round.get("questions").get(1).get("difficulty").asText()).isEqualTo("medium");
            assertThat(raw).doesNotContain(FIRST_RIGHT, "++count", SECOND_RIGHT, "solution", "acceptedVariants");
        }

        @Test
        @DisplayName("picks up an unfinished round where it was left, at no extra attempt")
        void resumes() throws Exception {
            long id = challenge(2);
            long round = round(student, id);
            answer(student, id, round, 0, FIRST_RIGHT);
            show(student, id, round, 1).andExpect(status().isOk());

            JsonNode again = started(student, id);
            assertThat(again.get("resumed").asBoolean()).isTrue();
            assertThat(again.get("attemptId").asLong()).isEqualTo(round);
            assertThat(again.get("attemptsUsed").asLong()).isEqualTo(1);
            assertThat(again.get("attemptsRemaining").asLong()).isEqualTo(1);
            assertThat(again.get("score").asInt()).isEqualTo(130);
            assertThat(again.get("answered")).hasSize(1);
            JsonNode done = again.get("answered").get(0);
            assertThat(done.get("position").asInt()).isZero();
            assertThat(done.get("isCorrect").asBoolean()).isTrue();
            assertThat(done.get("timedOut").asBoolean()).isFalse();
            assertThat(done.get("points").asInt()).isEqualTo(130);
        }

        @Test
        @DisplayName("resumes even when the round used the last attempt")
        void resumesAtTheLimit() throws Exception {
            long id = challenge(1);
            long round = round(student, id);

            JsonNode again = started(student, id);
            assertThat(again.get("attemptId").asLong()).isEqualTo(round);
            assertThat(again.get("attemptsRemaining").asLong()).isZero();
        }

        @Test
        @DisplayName("is refused once every attempt is used")
        void limit() throws Exception {
            long id = challenge(1);
            finish(student, id, round(student, id));

            start(student, id).andExpect(status().isConflict())
                    .andExpect(jsonPath("$.message").value("You have used all 1 attempts for this challenge."));
        }

        @Test
        @DisplayName("starts a fresh round after a finished one while attempts are left")
        void freshAfterFinished() throws Exception {
            long id = challenge(null);
            long first = round(student, id);
            finish(student, id, first);

            JsonNode next = started(student, id);
            assertThat(next.get("resumed").asBoolean()).isFalse();
            assertThat(next.get("attemptId").asLong()).isNotEqualTo(first);
            assertThat(next.get("attemptsUsed").asLong()).isEqualTo(2);
            assertThat(next.has("attemptsRemaining") && !next.get("attemptsRemaining").isNull()).isFalse();
        }

        @Test
        @DisplayName("counts the attempts the old page saved before rounds")
        void legacyAttemptsCount() throws Exception {
            long id = challenge(1);
            legacyAttempt(student, id);

            start(student, id).andExpect(status().isConflict());
        }

        @Test
        @DisplayName("is the only way to play now: the old page's own score is refused, with a reason")
        void oldPageRefused() throws Exception {
            long id = challenge(null);

            oldPageSave(student, id).andExpect(status().isConflict())
                    .andExpect(jsonPath("$.message").value("Translation challenges are checked as you play now, "
                            + "so this round couldn't be saved. Reload the page to play it again."));
            assertThat(attemptRepository.findAll()).noneMatch(a -> a.getChallenge().getChallengeId() == id);
            oldPageSave(outsider, id).andExpect(status().isNotFound());
            oldPageSave(student, create(sniper())).andExpect(status().isOk());
        }

        @Test
        @DisplayName("is needed for the answers: a student's view of the challenge has none")
        void studentViewHasNoAnswers() throws Exception {
            long id = challenge(null);
            String raw = send(get("/api/class-challenges/" + id), student, null).andExpect(status().isOk())
                    .andReturn().getResponse().getContentAsString();
            JsonNode first = objectMapper.readTree(raw).get("items").get(0);

            assertThat(raw).doesNotContain(FIRST_RIGHT, "++count", SECOND_RIGHT, "solution", "acceptedVariants");
            List<String> fields = new ArrayList<>();
            first.fieldNames().forEachRemaining(fields::add);
            assertThat(fields).containsExactlyInAnyOrder("prompt", "topic", "difficulty");
            assertThat(first.get("prompt").asText()).isEqualTo("Add one to count.");
            assertThat(first.get("topic").asText()).isEqualTo("operators");
            assertThat(first.get("difficulty").asText()).isEqualTo("easy");
            assertThat(objectMapper.readTree(raw).get("items").get(1).has("topic")).isFalse();

            JsonNode teacherView = body(send(get("/api/classes/" + classId + "/challenges/" + id), teacher, null));
            assertThat(teacherView.get("items").get(0).get("solution").asText()).isEqualTo(FIRST_RIGHT);
            assertThat(teacherView.get("items").get(0).get("acceptedVariants").get(0).asText()).isEqualTo("++count;");
            JsonNode sniperView = body(send(get("/api/class-challenges/" + create(sniper())), student, null));
            assertThat(sniperView.get("items").get(0).get("answers").get(0).asText()).isEqualTo(";");
        }

        @Test
        @DisplayName("is only for Translation challenges")
        void translationOnly() throws Exception {
            long id = create(sniper());
            start(student, id).andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.message").value("Only Translation challenges are checked on the server."));
        }

        @Test
        @DisplayName("is not found for a student outside the class or a hidden challenge, and forbidden to teachers")
        void whoCanStart() throws Exception {
            long id = challenge(null);
            Map<String, Object> hidden = translation(null, twoQuestions());
            hidden.put("visible", false);
            long hiddenId = create(hidden);

            start(outsider, id).andExpect(status().isNotFound());
            start(student, hiddenId).andExpect(status().isNotFound());
            start(student, Long.MAX_VALUE).andExpect(status().isNotFound());
            start(teacher, id).andExpect(status().isForbidden());
            assertThat(attemptRepository.findAll())
                    .noneMatch(a -> a.getChallenge().getChallengeId() == id || a.getChallenge().getChallengeId() == hiddenId);
        }

        @Test
        @DisplayName("marks the challenge as having an open round until it's finished")
        void openRound() throws Exception {
            long id = challenge(null);
            assertThat(studentView(id).get("openRound").asBoolean()).isFalse();

            long round = round(student, id);
            assertThat(studentView(id).get("openRound").asBoolean()).isTrue();
            JsonNode mine = null;
            for (JsonNode listed : body(send(get("/api/class-challenges"), student, null))) {
                if (listed.get("challengeId").asLong() == id) mine = listed;
            }
            assertThat(mine).isNotNull();
            assertThat(mine.get("openRound").asBoolean()).isTrue();
            assertThat(body(send(get("/api/class-challenges/" + id), classmate, null)).get("openRound").asBoolean())
                    .isFalse();

            finish(student, id, round);
            assertThat(studentView(id).get("openRound").asBoolean()).isFalse();
        }
    }

    // ── playing ───────────────────────────────────────────────────────────

    @Nested
    @DisplayName("answering")
    class Answering {

        @Test
        @DisplayName("scores a right answer 50 points plus 5 for each second left, and records it")
        void rightAnswer() throws Exception {
            long id = challenge(null);
            long round = round(student, id);
            show(student, id, round, 0).andExpect(status().isOk())
                    .andExpect(jsonPath("$.position").value(0))
                    .andExpect(jsonPath("$.millisLeft").value(20000));
            clock.advance(Duration.ofSeconds(4));
            JsonNode reply = body(check(student, id, round, 0, FIRST_RIGHT, false));

            assertThat(reply.get("isCorrect").asBoolean()).isTrue();
            assertThat(reply.get("timedOut").asBoolean()).isFalse();
            assertThat(reply.get("feedbackText").isNull()).isTrue();
            assertThat(reply.get("mismatchedTokens")).isEmpty();
            assertThat(reply.get("points").asInt()).isEqualTo(130);
            assertThat(reply.get("finished").asBoolean()).isFalse();
            assertThat(reply.get("summary").isNull()).isTrue();

            ClassChallengeAnswer row = stored(round, 0);
            assertThat(row.getResult()).isEqualTo(CheckedAnswer.Result.CORRECT);
            assertThat(row.getElapsedMs()).isEqualTo(4000);
            assertThat(row.getMatchedAnswer()).isZero();
            assertThat(row.getPoints()).isEqualTo(130);
            assertThat(row.getTimeLimitSeconds()).isEqualTo(20);
            assertThat(row.getPrompt()).isEqualTo("Add one to count.");
            assertThat(row.getTopic()).isEqualTo("operators");
            assertThat(row.getDifficulty()).isEqualTo("easy");
            assertThat(storedRound(round).getScore()).isEqualTo(130);
            show(student, id, round, 0).andExpect(jsonPath("$.millisLeft").value(0));
        }

        @Test
        @DisplayName("accepts one of the teacher's other answers, however it's spaced")
        void acceptedVariant() throws Exception {
            long id = challenge(null);
            long round = round(student, id);

            assertThat(answer(student, id, round, 0, "  ++count ;").get("isCorrect").asBoolean()).isTrue();
            assertThat(stored(round, 0).getMatchedAnswer()).isEqualTo(1);
        }

        @Test
        @DisplayName("points at the first wrong token of a wrong answer, with a hint")
        void wrongAnswer() throws Exception {
            long id = challenge(null);
            long round = round(student, id);
            answer(student, id, round, 0, FIRST_RIGHT);
            JsonNode reply = answer(student, id, round, 1, SECOND_WRONG);

            assertThat(reply.get("isCorrect").asBoolean()).isFalse();
            assertThat(reply.get("timedOut").asBoolean()).isFalse();
            assertThat(reply.get("points").asInt()).isZero();
            assertThat(reply.get("feedbackText").asText()).isEqualTo("Use `==` to compare. A single `=` stores a value.");
            JsonNode token = reply.get("mismatchedTokens").get(0);
            assertThat(token.get("index").asInt()).isEqualTo(3);
            assertThat(token.get("start").asInt()).isEqualTo(10);
            assertThat(token.get("end").asInt()).isEqualTo(11);
            assertThat(token.get("found").asText()).isEqualTo("=");
            assertThat(token.get("expected").asText()).isEqualTo("==");
            assertThat(stored(round, 1).getResult()).isEqualTo(CheckedAnswer.Result.WRONG);
        }

        @Test
        @DisplayName("times a question out by the server's clock, after its limit and 5 seconds for the network")
        void serverClock() throws Exception {
            long id = challenge(null);
            long round = round(student, id);
            show(student, id, round, 0).andExpect(status().isOk());
            clock.advance(Duration.ofMillis(25_001));
            JsonNode reply = body(check(student, id, round, 0, FIRST_RIGHT, false));

            assertThat(reply.get("isCorrect").asBoolean()).isFalse();
            assertThat(reply.get("timedOut").asBoolean()).isTrue();
            assertThat(reply.get("points").asInt()).isZero();
            assertThat(reply.get("feedbackText").asText())
                    .isEqualTo("Time's up: your answer was right, but it came after the 20 seconds.");
            assertThat(stored(round, 0).getResult()).isEqualTo(CheckedAnswer.Result.TIMED_OUT);
        }

        @Test
        @DisplayName("still counts a right answer that arrives within the network allowance, for the base points")
        void withinGrace() throws Exception {
            long id = challenge(null);
            long round = round(student, id);
            show(student, id, round, 0).andExpect(status().isOk());
            clock.advance(Duration.ofSeconds(25));
            JsonNode reply = body(check(student, id, round, 0, FIRST_RIGHT, false));

            assertThat(reply.get("isCorrect").asBoolean()).isTrue();
            assertThat(reply.get("points").asInt()).isEqualTo(50);
        }

        @Test
        @DisplayName("times out an answer the game sends when its own timer ran out")
        void gameTimedOut() throws Exception {
            long id = challenge(null);
            long round = round(student, id);
            show(student, id, round, 0).andExpect(status().isOk());
            clock.advance(Duration.ofSeconds(3));
            JsonNode reply = body(check(student, id, round, 0, FIRST_RIGHT, true));

            assertThat(reply.get("timedOut").asBoolean()).isTrue();
            assertThat(reply.get("points").asInt()).isZero();
        }

        @Test
        @DisplayName("reads a check with no body as an empty answer")
        void noBody() throws Exception {
            long id = challenge(null);
            long round = round(student, id);
            show(student, id, round, 0).andExpect(status().isOk());
            JsonNode reply = body(send(post("/api/class-challenges/" + id + "/rounds/" + round + "/items/0/check"),
                    student, null));

            assertThat(reply.get("isCorrect").asBoolean()).isFalse();
            assertThat(reply.get("timedOut").asBoolean()).isFalse();
            assertThat(stored(round, 0).getSubmittedAnswer()).isEmpty();
        }

        @Test
        @DisplayName("answers a repeated check with the stored verdict, without judging it again")
        void repeatCheck() throws Exception {
            long id = challenge(null);
            long round = round(student, id);
            answer(student, id, round, 0, FIRST_RIGHT);
            clock.advance(Duration.ofSeconds(4));
            JsonNode again = body(check(student, id, round, 0, "nonsense", false));

            assertThat(again.get("isCorrect").asBoolean()).isTrue();
            assertThat(again.get("points").asInt()).isEqualTo(130);
            assertThat(stored(round, 0).getSubmittedAnswer()).isEqualTo(FIRST_RIGHT);
            assertThat(stored(round, 0).getElapsedMs()).isEqualTo(4000);
            assertThat(storedRound(round).getScore()).isEqualTo(130);
        }

        @Test
        @DisplayName("gives the time left from the first show when a question is shown again")
        void showAgain() throws Exception {
            long id = challenge(null);
            long round = round(student, id);
            show(student, id, round, 0).andExpect(jsonPath("$.millisLeft").value(20000));
            clock.advance(Duration.ofSeconds(3));
            show(student, id, round, 0).andExpect(jsonPath("$.millisLeft").value(17000));
            clock.advance(Duration.ofSeconds(30));
            show(student, id, round, 0).andExpect(jsonPath("$.millisLeft").value(0));
            check(student, id, round, 0, FIRST_RIGHT, false).andExpect(status().isOk());
            show(student, id, round, 0).andExpect(status().isOk()).andExpect(jsonPath("$.millisLeft").value(0));
        }

        @Test
        @DisplayName("keeps the questions in order, one at a time")
        void order() throws Exception {
            long id = challenge(null);
            long round = round(student, id);

            check(student, id, round, 0, FIRST_RIGHT, false).andExpect(status().isConflict())
                    .andExpect(jsonPath("$.message").value("Show the question before answering it."));
            show(student, id, round, 1).andExpect(status().isConflict())
                    .andExpect(jsonPath("$.message").value("Show the questions in order."));
            show(student, id, round, 2).andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.message").value("This round has no question 3."));
            show(student, id, round, -1).andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.message").value("This round has no question 0."));
            show(student, id, round, 0).andExpect(status().isOk());
            show(student, id, round, 1).andExpect(status().isConflict())
                    .andExpect(jsonPath("$.message").value("Answer the question on screen first."));
            check(student, id, round, 1, SECOND_RIGHT, false).andExpect(status().isConflict());
        }

        @Test
        @DisplayName("finishes the round on the last answer, with its score and counts")
        void finishes() throws Exception {
            long id = challenge(3);
            long round = round(student, id);
            JsonNode last = finish(student, id, round);

            assertThat(last.get("finished").asBoolean()).isTrue();
            JsonNode summary = last.get("summary");
            assertThat(summary.get("score").asInt()).isEqualTo(130);
            assertThat(summary.get("correctCount").asInt()).isEqualTo(1);
            assertThat(summary.get("totalCount").asInt()).isEqualTo(2);
            assertThat(summary.get("accuracy").asInt()).isEqualTo(50);
            assertThat(summary.get("durationSeconds").asInt()).isEqualTo(8);
            assertThat(summary.get("attemptsUsed").asLong()).isEqualTo(1);
            assertThat(summary.get("attemptsRemaining").asLong()).isEqualTo(2);

            ClassChallengeAttempt saved = storedRound(round);
            assertThat(saved.getCompletedAt()).isEqualTo(clock.instant());
            assertThat(saved.getSubmittedAt()).isEqualTo(LocalDateTime.ofInstant(clock.instant(), ZoneId.systemDefault()));
            assertThat(saved.isFinished()).isTrue();
        }

        @Test
        @DisplayName("counts no more than the time limit toward the round's duration")
        void durationIsCapped() throws Exception {
            long id = challenge(null);
            long round = round(student, id);
            show(student, id, round, 0).andExpect(status().isOk());
            clock.advance(Duration.ofSeconds(40));
            check(student, id, round, 0, FIRST_RIGHT, false).andExpect(status().isOk());
            JsonNode last = answer(student, id, round, 1, SECOND_RIGHT);

            assertThat(last.get("summary").get("durationSeconds").asInt()).isEqualTo(24);
            assertThat(last.get("summary").get("score").asInt()).isEqualTo(130);
            assertThat(last.get("summary").get("accuracy").asInt()).isEqualTo(50);
        }

        @Test
        @DisplayName("shows the teacher a round in play as unfinished, with its counts so far")
        @SuppressWarnings("unchecked")
        void unfinishedInResults() throws Exception {
            long id = challenge(null);
            long round = round(student, id);
            answer(student, id, round, 0, FIRST_RIGHT);
            String results = "/api/classes/" + classId + "/challenges/" + id + "/results";
            String path = "$.students[?(@.username == '" + student.getUsername() + "')].attempts[0]";

            String body = send(get(results), teacher, null).andExpect(status().isOk())
                    .andReturn().getResponse().getContentAsString();
            Map<String, Object> inPlay = ((List<Map<String, Object>>) JsonPath.read(body, path)).get(0);
            assertThat(inPlay).containsEntry("finished", false).containsEntry("score", 130)
                    .containsEntry("correctCount", 1).containsEntry("totalCount", 1).containsEntry("accuracy", 100);
            assertThat(inPlay.get("submittedAt")).isNotNull();
            legacyAttempt(classmate, id);
            String theirs = "$.students[?(@.username == '" + classmate.getUsername() + "')].attempts[0].finished";
            String withGraded = send(get(results), teacher, null).andReturn().getResponse().getContentAsString();
            assertThat((List<Object>) JsonPath.read(withGraded, theirs)).containsExactly(true);

            answer(student, id, round, 1, SECOND_RIGHT);
            body = send(get(results), teacher, null).andReturn().getResponse().getContentAsString();
            Map<String, Object> done = ((List<Map<String, Object>>) JsonPath.read(body, path)).get(0);
            assertThat(done).containsEntry("finished", true).containsEntry("totalCount", 2).containsEntry("score", 260);
        }

        @Test
        @DisplayName("refuses an answer too long to check, and still takes one after")
        void tooLong() throws Exception {
            long id = challenge(null);
            long round = round(student, id);
            show(student, id, round, 0).andExpect(status().isOk());

            check(student, id, round, 0, "x".repeat(501), false).andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.message").value("An answer can be at most 500 characters."));
            assertThat(stored(round, 0).getCheckedAt()).isNull();
            check(student, id, round, 0, "x".repeat(500), false).andExpect(status().isOk())
                    .andExpect(jsonPath("$.isCorrect").value(false));
        }

        @Test
        @DisplayName("gives a long answer more time, so a teacher's long line can still be won")
        void longSolution() throws Exception {
            String longLine = "int total = " + "x + ".repeat(15) + "xy;";
            assertThat(longLine).hasSize(75);
            long id = create(translation(null, List.of(question("Add them all up.", longLine))));

            JsonNode round = started(student, id);
            assertThat(round.get("questions").get(0).get("timeLimitSeconds").asInt()).isEqualTo(48);
            long attemptId = round.get("attemptId").asLong();
            show(student, id, attemptId, 0).andExpect(jsonPath("$.millisLeft").value(48000));
            clock.advance(Duration.ofSeconds(40));

            JsonNode reply = body(check(student, id, attemptId, 0, longLine, false));
            assertThat(reply.get("isCorrect").asBoolean()).isTrue();
            assertThat(reply.get("points").asInt()).isEqualTo(90);
        }
    }

    // ── what a round can't be changed or reached by ───────────────────────

    @Nested
    @DisplayName("a round in play")
    class InPlay {

        @Test
        @DisplayName("keeps the questions it started with when the teacher edits the challenge")
        void snapshot() throws Exception {
            long id = challenge(null);
            long round = round(student, id);
            update(id, translation(null, List.of(
                    question("Add one to count, the long way.", "count += 1;"),
                    question("Two", "b;"),
                    question("Three", "c;")))).andExpect(status().isOk());

            JsonNode resumed = started(student, id);
            assertThat(resumed.get("questions")).hasSize(2);
            assertThat(resumed.get("questions").get(0).get("prompt").asText()).isEqualTo("Add one to count.");
            assertThat(answer(student, id, round, 0, FIRST_RIGHT).get("isCorrect").asBoolean()).isTrue();
            assertThat(stored(round, 0).getPrompt()).isEqualTo("Add one to count.");

            JsonNode last = answer(student, id, round, 1, SECOND_RIGHT);
            assertThat(last.get("finished").asBoolean()).isTrue();
            assertThat(started(classmate, id).get("questions")).hasSize(3);
        }

        @Test
        @DisplayName("can't be shown or answered by another student")
        void othersRound() throws Exception {
            long id = challenge(null);
            long round = round(student, id);
            show(student, id, round, 0).andExpect(status().isOk());

            show(classmate, id, round, 0).andExpect(status().isNotFound())
                    .andExpect(jsonPath("$.message").value("Round not found."));
            check(classmate, id, round, 0, FIRST_RIGHT, false).andExpect(status().isNotFound());
            show(outsider, id, round, 0).andExpect(status().isNotFound());
            show(teacher, id, round, 0).andExpect(status().isForbidden());
            assertThat(stored(round, 0).getCheckedAt()).isNull();
        }

        @Test
        @DisplayName("can't be reached through another challenge's address")
        void otherChallenge() throws Exception {
            long id = challenge(null);
            long other = challenge(null);
            long round = round(student, id);

            show(student, other, round, 0).andExpect(status().isNotFound());
        }

        @Test
        @DisplayName("isn't one when the game graded the attempt itself")
        void gameGradedIsNotARound() throws Exception {
            long id = challenge(null);
            long attemptId = legacyAttempt(student, id);

            show(student, id, attemptId, 0).andExpect(status().isNotFound());
        }

        @Test
        @DisplayName("closes when the teacher hides the challenge")
        void hidden() throws Exception {
            long id = challenge(null);
            long round = round(student, id);
            show(student, id, round, 0).andExpect(status().isOk());
            Map<String, Object> hide = translation(null, twoQuestions());
            hide.put("visible", false);
            update(id, hide).andExpect(status().isOk());

            check(student, id, round, 0, FIRST_RIGHT, false).andExpect(status().isNotFound());
            show(student, id, round, 0).andExpect(status().isNotFound());
            start(student, id).andExpect(status().isNotFound());
        }
    }

    // ── the teacher's other accepted answers ──────────────────────────────

    @Nested
    @DisplayName("other accepted answers")
    class AcceptedVariants {

        private ResultActions createWith(Object variants) throws Exception {
            Map<String, Object> item = question("Add one to count.", FIRST_RIGHT);
            item.put("acceptedVariants", variants);
            return send(post("/api/classes/" + classId + "/challenges"), teacher, translation(null, List.of(item)));
        }

        @Test
        @DisplayName("are kept trimmed, without blanks, repeats or the solution itself")
        void cleaned() throws Exception {
            JsonNode created = body(createWith(List.of("  ++count; ", "", "   ", FIRST_RIGHT, "++count;", "count += 1;")));
            List<String> expected = List.of("++count;", "count += 1;");
            assertThat(objectMapper.convertValue(created.get("items").get(0).get("acceptedVariants"), List.class))
                    .isEqualTo(expected);

            long id = created.get("challengeId").asLong();
            JsonNode teacherView = body(send(get("/api/classes/" + classId + "/challenges/" + id), teacher, null));
            assertThat(objectMapper.convertValue(teacherView.get("items").get(0).get("acceptedVariants"), List.class))
                    .isEqualTo(expected);
        }

        @Test
        @DisplayName("are left out when there are none worth keeping")
        void noneLeft() throws Exception {
            JsonNode created = body(createWith(List.of(" ", FIRST_RIGHT)));
            assertThat(created.get("items").get(0).has("acceptedVariants")).isFalse();
        }

        @Test
        @DisplayName("allow up to 10 answers of up to 300 characters")
        void limits() throws Exception {
            List<String> ten = new ArrayList<>(IntStream.rangeClosed(1, 9).mapToObj(i -> "count += " + i + ";").toList());
            ten.add("y".repeat(300));
            ten.add("count += 1;");
            createWith(ten).andExpect(status().isOk());
        }

        static Stream<Arguments> invalid() {
            return Stream.of(
                    Arguments.of("not a list", "++count;", "Item 1: acceptedVariants must be a list of answers."),
                    Arguments.of("a number", List.of(1), "Item 1: each accepted answer must be text."),
                    Arguments.of("an empty entry", Arrays.asList((Object) null), "Item 1: each accepted answer must be text."),
                    Arguments.of("too long", List.of("y".repeat(301)),
                            "Item 1: each accepted answer must be at most 300 characters."),
                    Arguments.of("too many", IntStream.rangeClosed(1, 11).mapToObj(i -> "count += " + i + ";").toList(),
                            "Item 1: at most 10 other accepted answers."));
        }

        @ParameterizedTest(name = "{0}")
        @MethodSource("invalid")
        @DisplayName("are refused with a reason the teacher can act on")
        void refused(String caseName, Object variants, String message) throws Exception {
            createWith(variants).andExpect(status().isBadRequest()).andExpect(jsonPath("$.message").value(message));
        }

        @Test
        @DisplayName("count as right in a round, but are never sent to the student")
        void usedInRounds() throws Exception {
            long id = body(createWith(List.of("++count;", "count += 1;"))).get("challengeId").asLong();
            String raw = start(student, id).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
            assertThat(raw).doesNotContain("count += 1");
            long round = objectMapper.readTree(raw).get("attemptId").asLong();

            assertThat(answer(student, id, round, 0, "count+=1;").get("isCorrect").asBoolean()).isTrue();
            assertThat(stored(round, 0).getMatchedAnswer()).isEqualTo(2);
        }
    }

    // ── the per-question export ───────────────────────────────────────────

    @Nested
    @DisplayName("the answers CSV")
    class AnswersCsv {

        private static final String HEADER = "Name,Username,Attempt No,Attempt Started At,Attempt Finished,"
                + "Question No,Topic,Difficulty,Prompt,Shown At,Answered At,Time (ms),Time Limit (s),Result,Points,"
                + "Submitted Answer,Normalised Answer,Matched Answer,Wrong Token No,Found,Expected";

        private ResultActions download(User who, long cls, long id) throws Exception {
            return send(get("/api/classes/" + cls + "/challenges/" + id + "/answers.csv"), who, null);
        }

        private String csv(long id) throws Exception {
            return download(teacher, classId, id).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        }

        @Test
        @DisplayName("has a row for each question shown, with what was typed and what was wrong")
        void rowPerQuestion() throws Exception {
            long id = challenge(null);
            Instant startedAt = clock.instant();
            long round = round(student, id);
            Instant firstShown = clock.instant();
            answer(student, id, round, 0, "++count;");
            answer(student, id, round, 1, SECOND_WRONG);

            download(teacher, classId, id).andExpect(status().isOk())
                    .andExpect(header().string("Content-Type", "text/csv;charset=UTF-8"))
                    .andExpect(header().string("Content-Disposition",
                            "attachment; filename=\"challenge_" + id + "_answers.csv\""));
            String csv = csv(id);
            assertThat(csv.split("\n")[0]).isEqualTo(HEADER);
            List<Map<String, String>> rows = rows(csv);
            assertThat(rows).hasSize(2);

            assertThat(rows.get(0))
                    .containsEntry("Name", student.getUsername())
                    .containsEntry("Username", student.getUsername())
                    .containsEntry("Attempt No", "1")
                    .containsEntry("Attempt Started At", CsvExport.time(startedAt))
                    .containsEntry("Attempt Finished", "yes")
                    .containsEntry("Question No", "1")
                    .containsEntry("Topic", "operators")
                    .containsEntry("Difficulty", "easy")
                    .containsEntry("Prompt", "Add one to count.")
                    .containsEntry("Shown At", CsvExport.time(firstShown))
                    .containsEntry("Answered At", CsvExport.time(firstShown.plusSeconds(4)))
                    .containsEntry("Time (ms)", "4000")
                    .containsEntry("Time Limit (s)", "20")
                    .containsEntry("Result", "correct")
                    .containsEntry("Points", "130")
                    .containsEntry("Submitted Answer", "'++count;")
                    .containsEntry("Normalised Answer", "'++ count ;")
                    .containsEntry("Matched Answer", "accepted answer 1")
                    .containsEntry("Wrong Token No", "")
                    .containsEntry("Found", "")
                    .containsEntry("Expected", "");
            assertThat(rows.get(1))
                    .containsEntry("Question No", "2")
                    .containsEntry("Topic", "")
                    .containsEntry("Difficulty", "medium")
                    .containsEntry("Result", "wrong")
                    .containsEntry("Points", "0")
                    .containsEntry("Submitted Answer", SECOND_WRONG)
                    .containsEntry("Normalised Answer", "if ( lives = 0 )")
                    .containsEntry("Matched Answer", "")
                    .containsEntry("Wrong Token No", "4")
                    .containsEntry("Found", "'=")
                    .containsEntry("Expected", "'==");
        }

        @Test
        @DisplayName("numbers each student's attempts, the old page's included, and labels every outcome")
        void attemptsAndLabels() throws Exception {
            long id = challenge(null);
            long first = round(student, id);
            show(student, id, first, 0).andExpect(status().isOk());
            clock.advance(Duration.ofSeconds(26));
            check(student, id, first, 0, FIRST_RIGHT, false).andExpect(status().isOk());
            answer(student, id, first, 1, SECOND_RIGHT);
            long second = round(student, id);
            show(student, id, second, 0).andExpect(status().isOk());
            legacyAttempt(classmate, id);
            long theirs = round(classmate, id);
            answer(classmate, id, theirs, 0, FIRST_RIGHT);

            List<Map<String, String>> rows = rows(csv(id));
            assertThat(rows).hasSize(4);
            assertThat(rows.get(0)).containsEntry("Attempt No", "1").containsEntry("Result", "timed out")
                    .containsEntry("Points", "0").containsEntry("Matched Answer", "solution")
                    .containsEntry("Time (ms)", "26000");
            assertThat(rows.get(1)).containsEntry("Attempt No", "1").containsEntry("Result", "correct")
                    .containsEntry("Matched Answer", "solution");
            assertThat(rows.get(2)).containsEntry("Attempt No", "2").containsEntry("Attempt Finished", "no")
                    .containsEntry("Result", "not answered").containsEntry("Answered At", "")
                    .containsEntry("Time (ms)", "").containsEntry("Points", "").containsEntry("Submitted Answer", "")
                    .containsEntry("Time Limit (s)", "20");
            assertThat(rows.get(3)).containsEntry("Username", classmate.getUsername())
                    .containsEntry("Attempt No", "2").containsEntry("Attempt Finished", "no");
        }

        @Test
        @DisplayName("keeps typed text from running as a spreadsheet formula, and quotes commas")
        void guarded() throws Exception {
            long id = create(translation(null, List.of(
                    question("-1 from lives, then print it.", "lives--;"),
                    question("Two", "b;"))));
            long round = round(student, id);
            answer(student, id, round, 0, "=1+1");
            answer(student, id, round, 1, "a, b");

            String csv = csv(id);
            assertThat(csv).contains("\"'-1 from lives, then print it.\"", ",'=1+1,", "\"a, b\"");
            List<Map<String, String>> rows = rows(csv);
            assertThat(rows.get(0)).containsEntry("Prompt", "'-1 from lives, then print it.")
                    .containsEntry("Submitted Answer", "'=1+1");
            assertThat(rows.get(1)).containsEntry("Submitted Answer", "a, b");
        }

        @Test
        @DisplayName("is only for the class owner or an admin")
        void ownerOnly() throws Exception {
            long id = challenge(null);

            download(otherTeacher, classId, id).andExpect(status().isForbidden());
            download(student, classId, id).andExpect(status().isForbidden());
            download(otherTeacher, otherClassId, id).andExpect(status().isNotFound());
            download(teacher, classId, Long.MAX_VALUE).andExpect(status().isNotFound());
            download(admin, classId, id).andExpect(status().isOk());
        }

        @Test
        @DisplayName("has only the header before anyone plays")
        void empty() throws Exception {
            assertThat(csv(challenge(null))).isEqualTo(HEADER + "\n");
        }

        @Test
        @DisplayName("is only for Translation challenges")
        void translationOnly() throws Exception {
            download(teacher, classId, create(sniper())).andExpect(status().isBadRequest());
        }
    }

    // ── deleting ──────────────────────────────────────────────────────────

    @Nested
    @DisplayName("deleting")
    class Deleting {

        @Test
        @DisplayName("a challenge also deletes its rounds and their answers")
        void deletingChallenge() throws Exception {
            long id = ClassChallengeRoundsTest.this.challenge(null);
            long round = round(student, id);
            answer(student, id, round, 0, FIRST_RIGHT);

            send(delete("/api/classes/" + classId + "/challenges/" + id), teacher, null)
                    .andExpect(status().isNoContent());

            assertThat(attemptRepository.findById(round)).isEmpty();
            assertThat(answerRepository.findAll()).noneMatch(a -> a.getAttempt().getAttemptId() == round);
        }

        @Test
        @DisplayName("a class also deletes its challenges' rounds and answers")
        void deletingClass() throws Exception {
            long id = ClassChallengeRoundsTest.this.challenge(null);
            long round = round(student, id);
            answer(student, id, round, 0, FIRST_RIGHT);

            send(delete("/api/classes/" + classId), teacher, null).andExpect(status().isNoContent());

            assertThat(attemptRepository.findById(round)).isEmpty();
            assertThat(answerRepository.findAll()).noneMatch(a -> a.getAttempt().getAttemptId() == round);
        }
    }

    // ── CSV reading ───────────────────────────────────────────────────────

    /** The rows under the header, each by column name; reads quoted cells the way a spreadsheet does. */
    private static List<Map<String, String>> rows(String csv) {
        List<List<String>> lines = parse(csv);
        List<String> header = lines.get(0);
        List<Map<String, String>> rows = new ArrayList<>();
        for (List<String> line : lines.subList(1, lines.size())) {
            assertThat(line).hasSameSizeAs(header);
            Map<String, String> row = new LinkedHashMap<>();
            for (int i = 0; i < header.size(); i++) {
                row.put(header.get(i), line.get(i));
            }
            rows.add(row);
        }
        return rows;
    }

    private static List<List<String>> parse(String csv) {
        List<List<String>> lines = new ArrayList<>();
        List<String> line = new ArrayList<>();
        StringBuilder cell = new StringBuilder();
        boolean quoted = false;
        for (int i = 0; i < csv.length(); i++) {
            char c = csv.charAt(i);
            if (quoted) {
                if (c == '"' && i + 1 < csv.length() && csv.charAt(i + 1) == '"') {
                    cell.append('"');
                    i++;
                } else if (c == '"') {
                    quoted = false;
                } else {
                    cell.append(c);
                }
            } else if (c == '"') {
                quoted = true;
            } else if (c == ',') {
                line.add(cell.toString());
                cell.setLength(0);
            } else if (c == '\n') {
                line.add(cell.toString());
                cell.setLength(0);
                lines.add(line);
                line = new ArrayList<>();
            } else {
                cell.append(c);
            }
        }
        return lines;
    }
}
