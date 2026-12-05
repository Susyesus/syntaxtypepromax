package com.syntaxtype.demo.features.translation;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.syntaxtype.demo.features.translation.service.TestSetsAccess;
import com.syntaxtype.demo.features.translation.service.TranslationBank;
import com.syntaxtype.demo.features.translation.service.TranslationBank.Prompt;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The server picks and labels Translation Terminal's test set now. It has to
 * do so exactly as the browser did, or one set would show up under two labels.
 */
@DisplayName("Translation test sets")
class TestSetsTest {

    private final TranslationBank.Banks builtIn = TestSetsAccess.loadBuiltIn(new ObjectMapper());

    @Test
    @DisplayName("FNV-1a fingerprints match testSets.js")
    void fingerprints() {
        for (JsonNode v : JsReference.get().get("fingerprints")) {
            assertThat(TestSetsAccess.fingerprint(v.get("text").asText())).isEqualTo(v.get("hash").asText());
        }
    }

    @Test
    @DisplayName("strings are written as JSON.stringify writes them")
    void jsonStrings() {
        for (JsonNode v : JsReference.get().get("jsonStrings")) {
            assertThat(TestSetsAccess.jsonString(v.get("text").asText())).isEqualTo(v.get("json").asText());
        }
    }

    @Test
    @DisplayName("ids sort as localeCompare with numeric collation sorts them")
    void idOrder() {
        JsonNode order = JsReference.get().get("idOrder");
        List<String> ids = texts(order.get("input"));
        ids.sort(TestSetsAccess::compareIds);
        assertThat(ids).isEqualTo(texts(order.get("sorted")));
    }

    @Test
    @DisplayName("the built-in bank gives the 16 prompts the browser picked")
    void sameSet() {
        List<Prompt> set = TranslationBank.testSet(builtIn.test());
        assertThat(set).extracting(Prompt::id).isEqualTo(texts(JsReference.get().get("testSet").get("ids")));
    }

    @Test
    @DisplayName("without variants, the label is the one the browser made")
    void sameLabelWithoutVariants() {
        List<Prompt> set = TranslationBank.testSet(builtIn.test()).stream()
                .map(p -> new Prompt(p.id(), p.topic(), p.difficulty(), p.damage(), p.prompt(), p.solution(), null))
                .toList();
        assertThat(TranslationBank.testSetLabel(set)).isEqualTo(JsReference.get().get("testSet").get("label").asText());
    }

    @Test
    @DisplayName("with the accepted variants, the label is a new one")
    void variantsMakeANewLabel() {
        String label = TranslationBank.testSetLabel(TranslationBank.testSet(builtIn.test()));
        assertThat(label).matches("^translation-[0-9a-f]{8}$")
                .isNotEqualTo(JsReference.get().get("testSet").get("label").asText());
    }

    /**
     * Pre-Tests and Post-Tests are paired by this label. Editing the built-in
     * test bank changes it, so a change here has to be deliberate: Pre-Tests
     * saved under the old label won't pair with Post-Tests under the new one.
     */
    @Test
    @DisplayName("the built-in test set's label is pinned")
    void pinnedLabel() {
        assertThat(TranslationBank.testSetLabel(TranslationBank.testSet(builtIn.test())))
                .isEqualTo("translation-450ef659");
    }

    @Test
    @DisplayName("a faculty bank with unpadded ids gives the set and label the browser would")
    void facultyIds() {
        JsonNode faculty = JsReference.get().get("facultySet");
        List<Prompt> bank = new ArrayList<>();
        faculty.get("bank").forEach(p -> bank.add(new Prompt(p.get("id").asText(), p.get("topic").asText(),
                p.get("difficulty").asText(), null, p.get("prompt").asText(), p.get("solution").asText(), null)));

        List<Prompt> set = TranslationBank.testSet(bank);

        assertThat(set).extracting(Prompt::id).isEqualTo(texts(faculty.get("ids")));
        assertThat(TranslationBank.testSetLabel(set)).isEqualTo(faculty.get("label").asText());
    }

    @Test
    @DisplayName("the label doesn't depend on the order the set is in")
    void labelIgnoresOrder() {
        List<Prompt> set = new ArrayList<>(TranslationBank.testSet(builtIn.test()));
        String label = TranslationBank.testSetLabel(set);
        java.util.Collections.reverse(set);
        assertThat(TranslationBank.testSetLabel(set)).isEqualTo(label);
    }

    private static List<String> texts(JsonNode array) {
        List<String> out = new ArrayList<>();
        array.forEach(n -> out.add(n.asText()));
        return out;
    }
}
