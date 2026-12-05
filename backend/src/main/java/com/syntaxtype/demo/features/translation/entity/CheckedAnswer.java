package com.syntaxtype.demo.features.translation.entity;

import jakarta.persistence.Column;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.MappedSuperclass;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;

/**
 * A prompt put in front of a student and the answer the server checked for it:
 * what the prompt said, when it was shown and answered, what was typed, how it
 * was read and judged, and the first wrong token. Translation Terminal's rounds
 * (TranslationAttemptItem) and class challenges (ClassChallengeAnswer) each keep
 * these in their own table, so class work never reaches the study's data.
 */
@MappedSuperclass
@Getter
@Setter
public abstract class CheckedAnswer {

    public enum Result { CORRECT, WRONG, TIMED_OUT }

    /** From 0, in the order the prompts were shown. */
    @Column(nullable = false)
    private int position;

    @Column(length = 64)
    private String topic;

    @Column(length = 32)
    private String difficulty;

    /** The prompt as the student saw it, kept in case it is edited later. */
    @Column(length = 1000)
    private String prompt;

    @Column(nullable = false)
    private Instant shownAt;

    private Instant checkedAt;

    @Column(length = 500)
    private String submittedAnswer;

    /** The answer's tokens joined by single spaces, which is what was compared. */
    @Column(length = 2000)
    private String normalisedAnswer;

    @Enumerated(EnumType.STRING)
    @Column(length = 16)
    private Result result;

    /** From shownAt to checkedAt, by the server's clock. */
    private Integer elapsedMs;

    /** 0 for the expected answer, n for its nth accepted variant; null when none matched. */
    private Integer matchedAnswer;

    /** The first wrong token: its number from 0, where it is in the answer, and what was there and expected. */
    private Integer mismatchIndex;
    private Integer mismatchStart;
    private Integer mismatchEnd;

    @Column(length = 200)
    private String mismatchFound;

    @Column(length = 200)
    private String mismatchExpected;

    @Column(length = 500)
    private String feedbackText;
}
