package com.syntaxtype.demo.features.translation;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.syntaxtype.demo.features.translation.service.AnswerCheck;
import com.syntaxtype.demo.features.translation.service.TestSetsAccess;
import com.syntaxtype.demo.features.translation.service.TranslationBank;
import com.syntaxtype.demo.features.translation.service.TranslationBank.Prompt;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.HashSet;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The built-in prompt banks, which moved here from the frontend (the old
 * translationPrompts.js and its tests): 32 prompts each, 8 per topic, the
 * two banks kept apart so Practice can't leak the test, and ids that never
 * match the first question set's.
 */
@DisplayName("Built-in Translation banks")
class BuiltInBankTest {

    private final TranslationBank.Banks banks = TestSetsAccess.loadBuiltIn(new ObjectMapper());

    @Test
    @DisplayName("hold 32 prompts each, 8 per topic")
    void coverage() {
        for (List<Prompt> bank : List.of(banks.practice(), banks.test())) {
            assertThat(bank).hasSize(32);
            for (String topic : TranslationBank.TOPICS) {
                assertThat(bank.stream().filter(p -> topic.equals(p.topic()))).as(topic).hasSize(8);
            }
        }
    }

    @Test
    @DisplayName("keep Practice and test apart, with second-set ids")
    void disjointIds() {
        Set<String> practiceIds = new HashSet<>();
        banks.practice().forEach(p -> practiceIds.add(p.id()));
        assertThat(banks.practice()).allSatisfy(p -> assertThat(p.id()).matches("^P2-\\d{2}$"));
        assertThat(banks.test()).allSatisfy(p -> {
            assertThat(p.id()).matches("^T2-\\d{2}$");
            assertThat(practiceIds).doesNotContain(p.id());
        });
        assertThat(practiceIds).hasSize(banks.practice().size());
        assertThat(banks.test().stream().map(Prompt::id).distinct()).hasSize(banks.test().size());
    }

    @Test
    @DisplayName("never accept a Practice answer for a test prompt, so Practice can't hand out test answers")
    void practiceLeaksNoTestAnswer() {
        for (Prompt practice : banks.practice()) {
            for (String answer : practice.acceptedAnswers()) {
                for (Prompt test : banks.test()) {
                    assertThat(AnswerCheck.check(answer, test.acceptedAnswers()).correct())
                            .as("%s's %s for %s", practice.id(), answer, test.id()).isFalse();
                }
            }
        }
    }

    @Test
    @DisplayName("give every prompt a difficulty and damage, and accept its own answers")
    void wellFormed() {
        for (Prompt p : concat()) {
            assertThat(p.difficulty()).as(p.id()).isIn("easy", "medium", "hard");
            assertThat(p.damage()).as(p.id()).isPositive();
            assertThat(p.prompt()).as(p.id()).isNotBlank();
            for (String answer : p.acceptedAnswers()) {
                assertThat(AnswerCheck.check(answer, p.acceptedAnswers()).correct()).as(answer).isTrue();
            }
        }
    }

    @Test
    @DisplayName("never list an expected answer again as a variant, nor a variant twice")
    void variantsDiffer() {
        for (Prompt p : concat()) {
            Set<String> seen = new HashSet<>();
            for (String answer : p.acceptedAnswers()) {
                String tokens = AnswerCheck.check(answer, List.of(answer)).normalisedAnswer();
                assertThat(seen.add(tokens)).as("%s repeats %s", p.id(), answer).isTrue();
            }
        }
    }

    @Test
    @DisplayName("keep the \\n in printf variants as two characters, not a line break")
    void escapedNewline() {
        Prompt p = banks.practice().stream().filter(x -> x.id().equals("P2-04")).findFirst().orElseThrow();
        assertThat(p.acceptedVariants()).containsExactly("printf(\"Hi!\\n\");");
    }

    @Test
    @DisplayName("make a 16-prompt test, 4 per topic, easy, medium, medium, hard")
    void testSet() {
        List<Prompt> set = TranslationBank.testSet(banks.test());
        assertThat(set).hasSize(16);
        for (String topic : TranslationBank.TOPICS) {
            assertThat(set.stream().filter(p -> topic.equals(p.topic())).map(Prompt::difficulty).toList())
                    .as(topic).containsExactly("easy", "medium", "medium", "hard");
        }
    }

    private List<Prompt> concat() {
        return java.util.stream.Stream.concat(banks.practice().stream(), banks.test().stream()).toList();
    }
}
