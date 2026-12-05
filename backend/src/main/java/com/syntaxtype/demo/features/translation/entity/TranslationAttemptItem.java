package com.syntaxtype.demo.features.translation.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;

/**
 * One prompt shown in a round and the answer checked for it (SRS T3.1 steps 3
 * and 8, SDD 5.1 TranslationAttemptItem): when it was shown, what the student
 * submitted, the answer as the check read it, the result and the time taken.
 *
 * Rows are keyed by their position in the round rather than by prompt, which is
 * where this departs from the SDD's unique (attempt_id, item_id): a long
 * Practice round can run out of new prompts and repeat one.
 */
@Entity
@Table(name = "translation_attempt_items", uniqueConstraints = {
        @UniqueConstraint(name = "uk_translation_attempt_position", columnNames = {"attempt_id", "position"})
})
@Getter
@Setter
@NoArgsConstructor
public class TranslationAttemptItem {

    public enum Result { CORRECT, WRONG, TIMED_OUT }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "attempt_id", nullable = false)
    private TranslationAttempt attempt;

    /** From 0, in the order the prompts were shown. */
    @Column(nullable = false)
    private int position;

    @Column(nullable = false, length = 64)
    private String itemId;

    @Column(length = 64)
    private String topic;

    @Column(length = 32)
    private String difficulty;

    /** The prompt as the student saw it, kept in case faculty edit it later. */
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
