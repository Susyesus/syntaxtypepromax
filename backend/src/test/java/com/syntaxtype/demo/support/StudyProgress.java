package com.syntaxtype.demo.support;

import com.syntaxtype.demo.features.lesson.entity.Score;
import com.syntaxtype.demo.features.lesson.repository.ScoreRepository;
import com.syntaxtype.demo.features.lesson.service.StudySessionRules;
import com.syntaxtype.demo.features.user.entity.User;

import java.time.LocalDateTime;

/**
 * Puts a student part-way through the study order by saving their earlier
 * sessions straight to the table, so a test about a Post-Test or a Practice
 * round can submit it without playing everything before it through the API.
 */
public final class StudyProgress {

    private StudyProgress() {
    }

    public static void preTestTaken(ScoreRepository scores, User student, String challengeType) {
        save(scores, student, challengeType, "PRE_TEST");
    }

    public static void practised(ScoreRepository scores, User student, String challengeType, int rounds) {
        for (int i = 0; i < rounds; i++) {
            save(scores, student, challengeType, "PRACTICE");
        }
    }

    /** A Pre-Test and the required practice rounds after it. */
    public static void readyForPostTest(ScoreRepository scores, User student, String challengeType) {
        preTestTaken(scores, student, challengeType);
        practised(scores, student, challengeType, StudySessionRules.REQUIRED_PRACTICE_ROUNDS);
    }

    private static void save(ScoreRepository scores, User student, String challengeType, String mode) {
        Score s = new Score();
        s.setUser(student);
        s.setChallengeType(challengeType);
        s.setModeType(mode);
        s.setAccuracy(100);
        s.setTimeInSeconds(30);
        s.setSubmittedAt(LocalDateTime.now());
        scores.save(s);
    }
}
