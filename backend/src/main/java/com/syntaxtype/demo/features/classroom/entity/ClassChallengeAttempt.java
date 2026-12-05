package com.syntaxtype.demo.features.classroom.entity;

import com.syntaxtype.demo.features.user.entity.Student;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.time.LocalDateTime;

/**
 * One play of a class challenge. Its own table rather than scores, so class
 * results never reach the leaderboards, personal stats or the Pre/Post
 * analytics, all of which read scores.
 *
 * Sniper challenges, and Translation challenges played before they were
 * checked on the server, are saved once finished, with the game's own counts.
 * A Translation round checked on the server is saved when it starts, which is
 * when it uses an attempt, and the server fills in its counts as each answer is
 * checked; completedAt stays empty until the last one.
 */
@Entity
@Table(name = "class_challenge_attempts",
        indexes = @Index(name = "idx_class_attempt_challenge_student", columnList = "challenge_id,student_id"))
@Getter
@Setter
@NoArgsConstructor
public class ClassChallengeAttempt {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long attemptId;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "challenge_id", nullable = false)
    private ClassChallenge challenge;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "student_id", nullable = false)
    private Student student;

    private int score;

    private int correctCount;

    private int totalCount;

    private int accuracy;

    private int durationSeconds;

    private LocalDateTime submittedAt;

    /** True for a round checked on the server; null for one the game graded itself. */
    private Boolean checkedOnServer;

    /** The questions as they were when the round started, answers included, so a teacher's edit can't change a round in play. */
    @Column(columnDefinition = "TEXT")
    private String itemsJson;

    private Instant startedAt;

    private Instant completedAt;

    /** Whether the round is over: always for a game-graded play, and after its last answer for a server-checked one. */
    public boolean isFinished() {
        return !Boolean.TRUE.equals(checkedOnServer) || completedAt != null;
    }

    @PrePersist
    protected void onCreate() {
        submittedAt = LocalDateTime.now();
    }
}
