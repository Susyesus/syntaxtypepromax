package com.syntaxtype.demo.features.classroom.dto;

import com.syntaxtype.demo.features.translation.dto.TranslationDtos.MismatchedToken;

import java.util.List;

/**
 * What a Translation class challenge round takes and gives. Nothing here has a
 * field for a solution or an accepted answer: the student gets the questions,
 * and after each answer, whether it was right and what to fix.
 */
public final class ChallengeRoundDtos {

    private ChallengeRoundDtos() {
    }

    /**
     * A round to play. answered lists the questions already answered when an
     * unfinished round is picked up again; the next one to show is at
     * answered.size().
     */
    public record RoundView(Long attemptId, Long challengeId, boolean resumed, List<QuestionView> questions,
                            List<AnsweredView> answered, int score, long attemptsUsed, Long attemptsRemaining) {
    }

    public record QuestionView(int position, String prompt, String topic, String difficulty, int timeLimitSeconds) {
    }

    public record AnsweredView(int position, boolean isCorrect, boolean timedOut, int points) {
    }

    /** millisLeft counts from when the question was first shown, so showing it again doesn't restart its time. */
    public record ShownQuestion(int position, long millisLeft) {
    }

    public record CheckRequest(String studentAnswer, Boolean timedOut) {
    }

    /** summary is filled in once the last question is answered, which finishes the round. */
    public record CheckReply(boolean isCorrect, boolean timedOut, String feedbackText,
                             List<MismatchedToken> mismatchedTokens, int points, boolean finished,
                             RoundSummary summary) {
    }

    public record RoundSummary(int score, int correctCount, int totalCount, int accuracy, int durationSeconds,
                               long attemptsUsed, Long attemptsRemaining) {
    }
}
