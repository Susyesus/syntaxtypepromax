package com.syntaxtype.demo.features.lesson;

import com.syntaxtype.demo.features.lesson.entity.TokenMisses;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** Wrong keys by token type (SRS T2.1): each game key lands in its own column. */
@DisplayName("Token misses")
class TokenMissesTest {

    private static List<Integer> counts(TokenMisses m) {
        return List.of(m.getSemicolon(), m.getComma(), m.getBrace(), m.getParenthesis(), m.getOther());
    }

    @Test
    @DisplayName("each token the game sends has its own count")
    void eachTokenHasItsCount() {
        TokenMisses m = TokenMisses.from(Map.of(
                "missing-semicolon", 1, "missing-comma", 2, "missing-brace", 3,
                "missing-parenthesis", 4, "missing-token", 5));

        assertThat(counts(m)).containsExactly(1, 2, 3, 4, 5);
    }

    @Test
    @DisplayName("any other key counts as other, and counts are kept from 0 to 10,000")
    void otherKeysAndBounds() {
        Map<String, Integer> sent = new HashMap<>();
        sent.put("=", 2);
        sent.put(null, 1);
        sent.put("missing-comma", -3);
        sent.put("missing-brace", null);
        sent.put("missing-semicolon", 50_000);

        assertThat(counts(TokenMisses.from(sent))).containsExactly(10_000, 0, 0, 0, 3);
    }

    @Test
    @DisplayName("nothing sent is not recorded; an empty map is no wrong keys")
    void nullAndEmpty() {
        assertThat(TokenMisses.from(null)).isNull();
        assertThat(counts(TokenMisses.from(Map.of()))).containsOnly(0);
    }
}
