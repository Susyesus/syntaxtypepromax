package com.syntaxtype.demo.features.translation.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.syntaxtype.demo.core.enums.ContentBank;
import com.syntaxtype.demo.core.enums.ContentGame;
import com.syntaxtype.demo.features.gamecontent.entity.GameContent;
import com.syntaxtype.demo.features.gamecontent.repository.GameContentRepository;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;

/**
 * Translation Terminal's prompts and their answers (SRS T3.1, SRS 3.4 Answer
 * Confidentiality). The answers live only on the server: the built-in banks in
 * content/translation-prompts.json, and faculty-authored ones in game_content.
 *
 * Faculty content replaces the built-in banks only when both its Practice and
 * test banks hold at least MIN_DATABASE_BANK prompts, the rule the game used in
 * the browser (useGameBanks), so a half-finished import never hands a student a
 * thin test.
 */
@Service
public class TranslationBank {

    public static final String BUILT_IN_RESOURCE = "content/translation-prompts.json";
    public static final int MIN_DATABASE_BANK = 10;
    public static final String PROMPT_ITEM_TYPE = "PROMPT";

    /** The test set: 4 prompts from each topic, easy, medium, medium, hard (frontend translationTestRun.js). */
    public static final List<String> TOPICS = List.of("basics", "conditionals", "loops", "functions");
    public static final int TEST_PROMPTS_PER_TOPIC = 4;
    public static final List<String> TEST_DIFFICULTY_PLAN = List.of("easy", "medium", "medium", "hard");

    public enum Source { BUILT_IN, DATABASE }

    /** One prompt. solution and acceptedVariants never go to a student: see TranslationController. */
    public record Prompt(String id, String topic, String difficulty, Integer damage, String prompt,
                         String solution, List<String> acceptedVariants) {
        public Prompt {
            acceptedVariants = acceptedVariants == null ? List.of() : List.copyOf(acceptedVariants);
        }

        /** The expected answer first, then the variants: what AnswerCheck takes. */
        public List<String> acceptedAnswers() {
            List<String> all = new ArrayList<>(1 + acceptedVariants.size());
            all.add(solution);
            all.addAll(acceptedVariants);
            return all;
        }
    }

    public record Banks(List<Prompt> practice, List<Prompt> test, Source source) {
    }

    private record BuiltInFile(List<Prompt> practice, List<Prompt> test) {
    }

    private final GameContentRepository repository;
    private final ObjectMapper objectMapper;
    private final Banks builtIn;

    public TranslationBank(GameContentRepository repository, ObjectMapper objectMapper) {
        this.repository = repository;
        this.objectMapper = objectMapper;
        this.builtIn = loadBuiltIn(objectMapper);
    }

    public Banks builtIn() {
        return builtIn;
    }

    /** The banks a round started now plays from. */
    public Banks current() {
        List<Prompt> practice = fromDatabase(ContentBank.PRACTICE);
        List<Prompt> test = fromDatabase(ContentBank.TEST);
        boolean usable = practice.size() >= MIN_DATABASE_BANK && test.size() >= MIN_DATABASE_BANK;
        return usable ? new Banks(practice, test, Source.DATABASE) : builtIn;
    }

    /** A prompt of the given source and bank, as it stands now, for checking an answer to it. */
    public Optional<Prompt> find(Source source, boolean testBank, String id) {
        List<Prompt> bank = source == Source.BUILT_IN
                ? (testBank ? builtIn.test() : builtIn.practice())
                : fromDatabase(testBank ? ContentBank.TEST : ContentBank.PRACTICE);
        return bank.stream().filter(p -> p.id().equals(id)).findFirst();
    }

    public static List<Prompt> testSet(List<Prompt> testBank) {
        return TestSets.pick(testBank, Prompt::id, Prompt::topic, Prompt::difficulty,
                TOPICS, TEST_PROMPTS_PER_TOPIC, TEST_DIFFICULTY_PLAN);
    }

    /**
     * The set's label (frontend translationTestSetId). A prompt with variants
     * adds them to what the label is made from, because they change what counts
     * as right; a set without any keeps the label it had in the browser.
     */
    public static String testSetLabel(List<Prompt> set) {
        List<Prompt> sorted = new ArrayList<>(set);
        sorted.sort((a, b) -> TestSets.compareIds(a.id(), b.id()));
        List<List<Object>> items = new ArrayList<>(sorted.size());
        for (Prompt p : sorted) {
            List<Object> item = new ArrayList<>(List.of(p.id(), p.prompt(), p.solution()));
            if (!p.acceptedVariants().isEmpty()) item.add(p.acceptedVariants());
            items.add(item);
        }
        return TestSets.label("translation", items);
    }

    private List<Prompt> fromDatabase(ContentBank bank) {
        List<Prompt> prompts = new ArrayList<>();
        for (GameContent row : repository.findByGameAndBankAndActiveTrueOrderByPositionAscContentIdAsc(
                ContentGame.TRANSLATION, bank)) {
            if (PROMPT_ITEM_TYPE.equals(row.getItemType())) {
                fromRow(row).ifPresent(prompts::add);
            }
        }
        return prompts;
    }

    /**
     * One faculty row, read the way the game read it in the browser (frontend
     * gameContent.js parsePayload). A row with a broken payload, or without a
     * prompt and a solution, can't be played or checked, so it is left out.
     */
    private Optional<Prompt> fromRow(GameContent row) {
        JsonNode payload;
        try {
            payload = objectMapper.readTree(row.getPayload());
        } catch (JsonProcessingException e) {
            return Optional.empty();
        }
        if (payload == null || !payload.isObject()) return Optional.empty();
        String prompt = text(payload, "prompt");
        String solution = text(payload, "solution");
        if (prompt == null || solution == null || solution.isBlank()) return Optional.empty();

        List<String> variants = new ArrayList<>();
        JsonNode rawVariants = payload.get("acceptedVariants");
        if (rawVariants != null && rawVariants.isArray()) {
            rawVariants.forEach(v -> {
                if (v.isTextual() && !v.asText().isBlank()) variants.add(v.asText());
            });
        }
        JsonNode damage = payload.get("damage");
        return Optional.of(new Prompt(
                row.getExternalId() != null ? row.getExternalId() : "db-" + row.getContentId(),
                row.getTopic() != null ? row.getTopic() : text(payload, "topic"),
                row.getDifficulty() != null ? row.getDifficulty() : text(payload, "difficulty"),
                damage != null && damage.canConvertToInt() ? damage.asInt() : null,
                prompt, solution, variants));
    }

    private static String text(JsonNode node, String field) {
        JsonNode value = node.get(field);
        return value != null && value.isTextual() ? value.asText() : null;
    }

    /** Fails the startup on a broken file: a game without answers to check against is worse than no deploy. */
    static Banks loadBuiltIn(ObjectMapper objectMapper) {
        try (InputStream in = new ClassPathResource(BUILT_IN_RESOURCE).getInputStream()) {
            BuiltInFile file = objectMapper.readValue(in, BuiltInFile.class);
            if (file.practice() == null || file.test() == null) {
                throw new IllegalStateException(BUILT_IN_RESOURCE + " needs a practice and a test bank.");
            }
            Set<String> ids = new HashSet<>();
            for (Prompt p : concat(file.practice(), file.test())) {
                if (p.id() == null || !ids.add(p.id())) {
                    throw new IllegalStateException(BUILT_IN_RESOURCE + ": missing or repeated id " + p.id());
                }
                for (String answer : p.acceptedAnswers()) {
                    if (answer == null || CTokens.tokenize(answer).isEmpty()) {
                        throw new IllegalStateException(BUILT_IN_RESOURCE + ": " + p.id() + " has an empty answer.");
                    }
                }
            }
            return new Banks(List.copyOf(file.practice()), List.copyOf(file.test()), Source.BUILT_IN);
        } catch (IOException e) {
            throw new UncheckedIOException("Can't read " + BUILT_IN_RESOURCE, e);
        }
    }

    private static List<Prompt> concat(List<Prompt> a, List<Prompt> b) {
        List<Prompt> all = new ArrayList<>(a);
        all.addAll(b);
        return all;
    }
}
