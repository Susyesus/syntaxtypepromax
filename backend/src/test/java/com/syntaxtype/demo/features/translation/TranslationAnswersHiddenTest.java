package com.syntaxtype.demo.features.translation;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.syntaxtype.demo.core.enums.Role;
import com.syntaxtype.demo.features.lesson.repository.ScoreRepository;
import com.syntaxtype.demo.features.translation.repository.TranslationAttemptItemRepository;
import com.syntaxtype.demo.features.translation.repository.TranslationAttemptRepository;
import com.syntaxtype.demo.features.translation.service.TranslationBank;
import com.syntaxtype.demo.features.translation.service.TranslationBank.Prompt;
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
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * SRS 3.4 Answer Confidentiality, verified: no response a student gets from
 * Translation Terminal's routes contains an expected answer or an accepted
 * variant, across a whole Practice bank and a whole test, right and wrong
 * answers both. The one route that does return them is closed to students.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@DisplayName("Translation answers stay on the server")
class TranslationAnswersHiddenTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private UserRepository userRepository;
    @Autowired private ScoreRepository scoreRepository;
    @Autowired private com.syntaxtype.demo.features.lesson.repository.DrillAttemptRepository drillAttemptRepository;
    @Autowired private TranslationAttemptRepository attemptRepository;
    @Autowired private TranslationAttemptItemRepository itemRepository;
    @Autowired private TranslationBank bank;

    private static final ObjectMapper JSON = new ObjectMapper();

    private TranslationApi api;
    private User student;
    private final List<String> responses = new ArrayList<>();

    @BeforeEach
    void setUp() {
        cleanUp();
        api = new TranslationApi(mockMvc);
        User u = new User();
        u.setUsername("tt-hidden-" + System.nanoTime());
        u.setEmail(u.getUsername() + "@example.invalid");
        u.setPassword("irrelevant");
        u.setUserRole(Role.STUDENT);
        student = TestAccounts.save(userRepository, u);
    }

    @AfterEach
    void cleanUp() {
        itemRepository.deleteAll();
        attemptRepository.deleteAll();
        drillAttemptRepository.deleteAll();
        scoreRepository.deleteAll();
    }

    @Test
    @DisplayName("in any reply to starting, showing or checking, Practice and test alike")
    void neverInAReply() throws Exception {
        play("PRE_TEST");
        StudyProgress.preTestTaken(scoreRepository, student, "CODE_CHALLENGES");
        play("PRACTICE");

        List<String> answers = allAnswers();
        List<String> texts = new ArrayList<>();
        for (String body : responses) collectStrings(JSON.readTree(body), texts);
        assertThat(texts).isNotEmpty();
        for (String text : texts) {
            for (String answer : answers) {
                assertThat(text).as("a reply holds the answer %s", answer).doesNotContain(answer);
            }
        }
        assertThat(String.join("\n", responses)).doesNotContain("solution").doesNotContain("acceptedVariants");
    }

    @Test
    @DisplayName("and the built-in banks with answers are for staff only")
    void builtInIsStaffOnly() throws Exception {
        mockMvc.perform(get("/api/translation/built-in").with(TranslationApi.as(student)))
                .andExpect(status().isForbidden());
    }

    /** Every prompt of the round, each answered wrong, then right where the round can repeat it. */
    private void play(String mode) throws Exception {
        JsonNode round = keep(api.start(student, mode));
        long id = round.get("attemptId").asLong();
        int position = 0;
        for (JsonNode p : round.get("prompts")) {
            String itemId = p.get("id").asText();
            keep(api.show(student, id, position, itemId));
            keep(api.check(student, id, position, itemId, "x", false));
            position++;
            if (mode.equals("PRACTICE")) {
                keep(api.show(student, id, position, itemId));
                keep(api.check(student, id, position, itemId, prompt(itemId).solution(), false));
                position++;
            }
        }
    }

    private JsonNode keep(ResultActions result) throws Exception {
        String body = result.andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        responses.add(body);
        return JSON.readTree(body);
    }

    private Prompt prompt(String id) {
        return Stream.concat(bank.builtIn().practice().stream(), bank.builtIn().test().stream())
                .filter(p -> p.id().equals(id)).findFirst().orElseThrow();
    }

    private List<String> allAnswers() {
        return Stream.concat(bank.builtIn().practice().stream(), bank.builtIn().test().stream())
                .flatMap(p -> p.acceptedAnswers().stream()).toList();
    }

    private static void collectStrings(JsonNode node, List<String> into) {
        if (node.isTextual()) into.add(node.asText());
        node.forEach(child -> collectStrings(child, into));
        node.fieldNames().forEachRemaining(into::add);
    }
}
