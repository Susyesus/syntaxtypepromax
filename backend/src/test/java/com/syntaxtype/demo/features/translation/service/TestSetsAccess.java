package com.syntaxtype.demo.features.translation.service;

import com.fasterxml.jackson.databind.ObjectMapper;

/** The package-private pieces of TestSets and TranslationBank, for the parity tests. */
public final class TestSetsAccess {

    private TestSetsAccess() {
    }

    public static String fingerprint(String text) {
        return TestSets.fingerprint(text);
    }

    public static String jsonString(String text) {
        return TestSets.jsonString(text);
    }

    public static int compareIds(String a, String b) {
        return TestSets.compareIds(a, b);
    }

    public static TranslationBank.Banks loadBuiltIn(ObjectMapper objectMapper) {
        return TranslationBank.loadBuiltIn(objectMapper);
    }
}
