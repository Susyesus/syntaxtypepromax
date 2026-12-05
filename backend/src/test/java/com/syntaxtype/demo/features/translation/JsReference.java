package com.syntaxtype.demo.features.translation;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;

/**
 * Outputs of the frontend's JavaScript (codeCompare.js tokenize, testSets.js
 * fingerprint, byId and pickTestSet, and JSON.stringify), saved in
 * translation/js-reference.json for the Java ports to match.
 *
 * To make it again, run the frontend functions over the inputs listed in the
 * file; the script that made it is described in the PR that added it.
 */
final class JsReference {

    private static JsonNode root;

    private JsReference() {
    }

    static synchronized JsonNode get() {
        if (root == null) {
            try (InputStream in = JsReference.class.getResourceAsStream("/translation/js-reference.json")) {
                root = new ObjectMapper().readTree(in);
            } catch (IOException e) {
                throw new UncheckedIOException(e);
            }
        }
        return root;
    }
}
