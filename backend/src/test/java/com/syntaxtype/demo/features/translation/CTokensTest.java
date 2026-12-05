package com.syntaxtype.demo.features.translation;

import com.fasterxml.jackson.databind.JsonNode;
import com.syntaxtype.demo.features.translation.service.CTokens;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

@DisplayName("C tokens for the Translation answer check")
class CTokensTest {

    @Test
    @DisplayName("match the frontend's tokenize() on every built-in answer and on the edge cases")
    void matchesJavaScript() {
        JsonNode vectors = JsReference.get().get("tokenizer");
        assertThat(vectors.size()).isGreaterThan(100);
        for (JsonNode v : vectors) {
            String input = v.get("input").asText();
            List<String> expected = new ArrayList<>();
            v.get("tokens").forEach(t -> expected.add(t.asText()));
            assertThat(CTokens.texts(CTokens.tokenize(input))).as("tokens of %s", input).isEqualTo(expected);
        }
    }

    @Test
    @DisplayName("know where each token is in the answer")
    void offsets() {
        String src = "  if(x ==0) /* c */ {";
        for (CTokens.Token t : CTokens.tokenize(src)) {
            assertThat(src.substring(t.start(), t.end())).isEqualTo(t.text());
        }
        assertThat(CTokens.tokenize(src)).extracting(CTokens.Token::start).containsExactly(2, 4, 5, 7, 9, 10, 20);
    }

    @Test
    @DisplayName("treat null as no tokens")
    void nullIsEmpty() {
        assertThat(CTokens.tokenize(null)).isEmpty();
    }
}
