package com.syntaxtype.demo.features.classroom.entity;

import com.syntaxtype.demo.features.translation.entity.CheckedAnswer;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/**
 * One question of a Translation class challenge round, and the answer the
 * server checked for it. Its own table, apart from Translation Terminal's, so
 * class work never reaches the study's data.
 */
@Entity
@Table(name = "class_challenge_answers", uniqueConstraints = {
        @UniqueConstraint(name = "uk_class_challenge_answer_position", columnNames = {"attempt_id", "position"})
})
@Getter
@Setter
@NoArgsConstructor
public class ClassChallengeAnswer extends CheckedAnswer {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "attempt_id", nullable = false)
    private ClassChallengeAttempt attempt;

    /** The seconds the student had for this question. */
    @Column(nullable = false)
    private int timeLimitSeconds;

    /** What the answer added to the round's score: 50 plus 5 a second left when right in time, else 0. */
    private Integer points;
}
