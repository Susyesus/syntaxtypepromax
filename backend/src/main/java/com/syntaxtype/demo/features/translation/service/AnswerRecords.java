package com.syntaxtype.demo.features.translation.service;

import com.syntaxtype.demo.features.translation.dto.TranslationDtos.CheckAnswerResponse;
import com.syntaxtype.demo.features.translation.dto.TranslationDtos.MismatchedToken;
import com.syntaxtype.demo.features.translation.entity.CheckedAnswer;
import com.syntaxtype.demo.features.translation.entity.CheckedAnswer.Result;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.time.Instant;
import java.util.List;

/**
 * Judges an answer to a shown prompt and stores the verdict on its record, the
 * same way for Translation Terminal's rounds and for class challenges.
 */
public final class AnswerRecords {

    /** Allowance for the network on top of the time limit, since the server times from when the show request arrived. */
    public static final Duration NETWORK_GRACE = Duration.ofSeconds(5);

    private AnswerRecords() {
    }

    /** Refuses an answer too long to check, before anything is stored. */
    public static String requireCheckable(String studentAnswer) {
        String answer = studentAnswer == null ? "" : studentAnswer;
        if (answer.length() > AnswerCheck.MAX_ANSWER_LENGTH) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "An answer can be at most " + AnswerCheck.MAX_ANSWER_LENGTH + " characters.");
        }
        return answer;
    }

    /**
     * Checks the answer against the prompt's accepted answers and stores the
     * result. An answer after the time limit and its grace, or one the game
     * sends when its timer ran out, is recorded as timed out and counts as wrong.
     */
    public static void record(CheckedAnswer item, String answer, List<String> acceptedAnswers,
                              boolean gameTimedOut, int limitSeconds, Instant now) {
        Duration elapsed = Duration.between(item.getShownAt(), now);
        boolean timedOut = gameTimedOut
                || elapsed.compareTo(Duration.ofSeconds(limitSeconds).plus(NETWORK_GRACE)) > 0;
        AnswerCheck.Result check = AnswerCheck.check(answer, acceptedAnswers);

        item.setCheckedAt(now);
        item.setSubmittedAnswer(answer);
        item.setNormalisedAnswer(clip(check.normalisedAnswer(), 2000));
        item.setElapsedMs((int) Math.min(Integer.MAX_VALUE, Math.max(0, elapsed.toMillis())));
        item.setResult(timedOut ? Result.TIMED_OUT : check.correct() ? Result.CORRECT : Result.WRONG);
        item.setMatchedAnswer(check.matchedAnswer());
        AnswerCheck.Mismatch m = check.mismatch();
        if (m != null) {
            item.setMismatchIndex(m.index());
            item.setMismatchStart(m.start());
            item.setMismatchEnd(m.end());
            item.setMismatchFound(m.found());
            item.setMismatchExpected(m.expected());
        }
        item.setFeedbackText(feedbackText(timedOut, check, limitSeconds));
    }

    /** The reply to a checked answer: the verdict, and what to fix when feedback is given and it was wrong. */
    public static CheckAnswerResponse reply(CheckedAnswer item, boolean withFeedback) {
        boolean correct = item.getResult() == Result.CORRECT;
        boolean timedOut = item.getResult() == Result.TIMED_OUT;
        if (!withFeedback || correct) return new CheckAnswerResponse(correct, timedOut, null, List.of());
        List<MismatchedToken> tokens = item.getMismatchIndex() == null ? List.of() : List.of(new MismatchedToken(
                item.getMismatchIndex(), item.getMismatchStart(), item.getMismatchEnd(),
                item.getMismatchFound(), item.getMismatchExpected()));
        return new CheckAnswerResponse(false, timedOut, item.getFeedbackText(), tokens);
    }

    private static String feedbackText(boolean timedOut, AnswerCheck.Result check, int limitSeconds) {
        if (!timedOut) return check.correct() ? null : check.mismatch().feedbackText();
        if (check.correct()) {
            return "Time's up: your answer was right, but it came after the " + limitSeconds + " seconds.";
        }
        return "Time's up. " + check.mismatch().feedbackText();
    }

    public static String clip(String text, int max) {
        return text == null || text.length() <= max ? text : text.substring(0, max);
    }
}
