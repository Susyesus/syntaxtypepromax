package com.syntaxtype.demo.features.translation.entity;

import com.syntaxtype.demo.features.lesson.entity.Score;
import com.syntaxtype.demo.features.user.entity.User;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;

/**
 * One round of Translation Terminal (SRS T3.1 step 8, SDD 5.1
 * TranslationAttempt): who played it, in which mode, from which bank, and the
 * session it was saved as. A round the student leaves before the end keeps its
 * rows with no score, so the records show every answer that was checked.
 */
@Entity
@Table(name = "translation_attempts", indexes = {
        @Index(name = "idx_translation_attempts_user", columnList = "user_id")
})
@Getter
@Setter
@NoArgsConstructor
public class TranslationAttempt {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "user_id", nullable = false)
    private User user;

    /** PRE_TEST, PRACTICE or POST_TEST. */
    @Column(nullable = false, length = 16)
    private String mode;

    /** BUILT_IN or DATABASE: which bank the prompts and answers came from. */
    @Column(nullable = false, length = 16)
    private String bankSource;

    /** The test set's label, for Pre-Test and Post-Test rounds. */
    @Column(length = 64)
    private String testSet;

    /** The test set's prompt ids, comma-separated, for Pre-Test and Post-Test rounds. */
    @Column(length = 2000)
    private String testItemIds;

    @Column(nullable = false)
    private Instant startedAt;

    /** When the round was saved as a session. */
    private Instant completedAt;

    @OneToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "score_id", unique = true)
    private Score score;
}
