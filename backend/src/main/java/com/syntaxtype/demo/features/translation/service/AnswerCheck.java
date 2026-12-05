package com.syntaxtype.demo.features.translation.service;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/**
 * Judges one Translation Terminal answer (SRS T3.1 steps 5 and 7, SDD 3.1.4).
 *
 * The answer and each accepted answer are split into C tokens, so spacing and
 * comments never matter, and the answer is right when its tokens equal those of
 * the expected answer or of one of its accepted variants. A header that ends in
 * ")" (if, else if, switch, while, for, a function) may also be followed by "{"
 * or "{}", since students often open the block they were about to write.
 *
 * A wrong answer gets its first wrong token, measured against whichever accepted
 * answer it follows the furthest, and a sentence naming the token expected there.
 */
public final class AnswerCheck {

    public static final int MAX_ANSWER_LENGTH = 500;

    /** How much of a token the records keep; a string literal can be as long as the answer. */
    static final int MAX_TOKEN_LENGTH = 200;

    /**
     * The first wrong token. index counts tokens from 0. start and end are where
     * to highlight in the answer, in UTF-16 units; when the answer stops early
     * they are equal and mark its end. found is null when a token is missing,
     * and expected is null when the answer has a token too many.
     */
    public record Mismatch(int index, int start, int end, String found, String expected, String feedbackText) {
    }

    /**
     * matchedAnswer is 0 for the expected answer and n for the nth variant, or
     * null when no accepted answer matched. mismatch is null when one did.
     */
    public record Result(boolean correct, Integer matchedAnswer, String normalisedAnswer, Mismatch mismatch) {
    }

    private static final Set<String> KEYWORDS = Set.of(
            "int", "float", "double", "char", "void", "long", "short", "unsigned", "signed", "const",
            "if", "else", "switch", "case", "default", "while", "do", "for",
            "break", "continue", "return", "struct", "sizeof");

    private AnswerCheck() {
    }

    /** acceptedAnswers holds the expected answer first, then its variants. */
    public static Result check(String answer, List<String> acceptedAnswers) {
        if (acceptedAnswers == null || acceptedAnswers.isEmpty()) {
            throw new IllegalArgumentException("A prompt needs an expected answer.");
        }
        List<CTokens.Token> given = CTokens.tokenize(answer);
        List<String> givenTexts = CTokens.texts(given);
        String normalised = String.join(" ", givenTexts);

        List<List<String>> references = new ArrayList<>(acceptedAnswers.size());
        for (String accepted : acceptedAnswers) {
            references.add(CTokens.texts(CTokens.tokenize(accepted)));
        }
        for (int r = 0; r < references.size(); r++) {
            if (matches(givenTexts, references.get(r))) {
                return new Result(true, r, normalised, null);
            }
        }
        return new Result(false, null, normalised, firstMismatch(given, givenTexts, references));
    }

    static boolean matches(List<String> given, List<String> reference) {
        if (given.equals(reference)) return true;
        if (!endsWithHeader(reference)) return false;
        int extra = given.size() - reference.size();
        if (extra < 1 || extra > 2 || !given.subList(0, reference.size()).equals(reference)) return false;
        List<String> tail = given.subList(reference.size(), given.size());
        return tail.equals(List.of("{")) || tail.equals(List.of("{", "}"));
    }

    private static boolean endsWithHeader(List<String> reference) {
        return !reference.isEmpty() && ")".equals(reference.get(reference.size() - 1));
    }

    private static Mismatch firstMismatch(List<CTokens.Token> given, List<String> givenTexts,
                                          List<List<String>> references) {
        List<String> reference = references.get(0);
        int k = commonPrefix(givenTexts, reference);
        for (List<String> other : references.subList(1, references.size())) {
            int p = commonPrefix(givenTexts, other);
            if (p > k) {
                k = p;
                reference = other;
            }
        }

        if (k == reference.size() && endsWithHeader(reference) && k < givenTexts.size() && "{".equals(givenTexts.get(k))) {
            k++;
            if (k < givenTexts.size() && "}".equals(givenTexts.get(k))) k++;
        }

        String found = k < givenTexts.size() ? givenTexts.get(k) : null;
        String expected = k < reference.size() ? reference.get(k) : null;
        int start;
        int end;
        if (found != null) {
            start = given.get(k).start();
            end = given.get(k).end();
        } else {
            start = given.isEmpty() ? 0 : given.get(given.size() - 1).end();
            end = start;
        }
        return new Mismatch(k, start, end, clip(found), clip(expected), feedbackText(found, expected, given.isEmpty()));
    }

    private static int commonPrefix(List<String> a, List<String> b) {
        int k = 0;
        while (k < a.size() && k < b.size() && a.get(k).equals(b.get(k))) k++;
        return k;
    }

    static String feedbackText(String found, String expected, boolean emptyAnswer) {
        if (emptyAnswer) {
            return "Your answer is empty. It starts with " + code(expected) + ".";
        }
        if (expected == null) {
            return "Remove " + code(found) + ": the answer is complete before it.";
        }
        if (found == null) {
            return "Your answer stops too early: " + code(expected) + " comes next." + hint(expected);
        }
        if (found.equalsIgnoreCase(expected)) {
            return "C is case-sensitive: write " + code(expected) + ", not " + code(found) + ".";
        }
        if ("==".equals(expected) && "=".equals(found)) {
            return "Use " + code("==") + " to compare. A single " + code("=") + " stores a value.";
        }
        return "Expected " + code(expected) + " here, not " + code(found) + "." + hint(expected);
    }

    private static String hint(String expected) {
        char first = expected.charAt(0);
        if (expected.equals(";")) return " A semicolon ends a C statement.";
        if (expected.equals("(") || expected.equals(")")) return " Conditions and arguments go inside parentheses.";
        if (expected.equals("{") || expected.equals("}")) return " Braces open and close a block.";
        if (expected.equals(",")) return " A comma separates the parts.";
        if (first == '"') return " Check the text inside the quotes.";
        if (first == '\'') return " Check the character inside the single quotes.";
        if (Character.isDigit(first)) return " Check the number in the prompt.";
        if (KEYWORDS.contains(expected)) return " Check the keyword or type the prompt asks for.";
        if (Character.isLetter(first) || first == '_') return " Names must match the prompt exactly.";
        return " Check the operator the prompt asks for.";
    }

    private static String code(String token) {
        return "`" + clip(token) + "`";
    }

    private static String clip(String token) {
        if (token == null || token.length() <= MAX_TOKEN_LENGTH) return token;
        return token.substring(0, MAX_TOKEN_LENGTH);
    }
}
