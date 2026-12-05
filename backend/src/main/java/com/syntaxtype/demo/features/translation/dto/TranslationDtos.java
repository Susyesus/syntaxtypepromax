package com.syntaxtype.demo.features.translation.dto;

import java.util.List;

/**
 * What Translation Terminal's API takes and gives. Nothing a student receives
 * has a field for an expected answer or an accepted variant (SRS 3.4); the
 * check's reply names one expected token, and only in Practice.
 */
public final class TranslationDtos {

    private TranslationDtos() {
    }

    /** mode: PRE_TEST, PRACTICE or POST_TEST. */
    public record StartRoundRequest(String mode) {
    }

    /**
     * A new round. prompts is the whole Practice bank, for the game to pick
     * from, or the test set in id order, for the game to shuffle.
     */
    public record RoundView(Long attemptId, String mode, String testSet, int timeLimitSeconds,
                            List<PromptView> prompts) {
    }

    public record PromptView(String id, String prompt, String topic, String difficulty, Integer damage) {
    }

    public record ShowPromptRequest(String itemId) {
    }

    public record ShownPrompt(int position, String itemId) {
    }

    public record CheckAnswerRequest(String itemId, String studentAnswer, Boolean timedOut) {
    }

    /**
     * The SRS T3.1 step 6 reply. In a Pre-Test or Post-Test, feedbackText is
     * null and mismatchedTokens is empty: the same prompts come back in the
     * Post-Test, so feedback there would teach the test.
     */
    public record CheckAnswerResponse(boolean isCorrect, boolean timedOut, String feedbackText,
                                      List<MismatchedToken> mismatchedTokens) {
    }

    /** start and end are where the wrong token is in the student's answer, in UTF-16 units. */
    public record MismatchedToken(int index, int start, int end, String found, String expected) {
    }
}
