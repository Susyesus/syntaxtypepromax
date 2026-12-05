package com.syntaxtype.demo.features.translation.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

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
public class TranslationAttemptItem extends CheckedAnswer {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "attempt_id", nullable = false)
    private TranslationAttempt attempt;

    @Column(nullable = false, length = 64)
    private String itemId;
}
