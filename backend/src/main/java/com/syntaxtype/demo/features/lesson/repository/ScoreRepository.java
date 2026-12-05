package com.syntaxtype.demo.features.lesson.repository;

import com.syntaxtype.demo.features.lesson.entity.Score;
import com.syntaxtype.demo.features.user.entity.User;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;

@Repository
public interface ScoreRepository extends JpaRepository<Score, Long> {
    List<Score> findByChallengeTypeOrderBySubmittedAtDesc(String challengeType);
    List<Score> findByUserOrderBySubmittedAtDesc(User user);

    boolean existsByUser_UserId(Long userId);

    boolean existsByUserAndSubmissionId(User user, String submissionId);

    /**
     * One student's Pre-Test, Practice and Post-Test sessions saved under the
     * given challenge types, in the order they were saved.
     */
    @Query("select s from Score s where s.user = :user and s.challengeType in :types "
            + "and s.modeType in ('PRE_TEST','PRACTICE','POST_TEST') order by s.id asc")
    List<Score> findStudySessions(@Param("user") User user, @Param("types") Collection<String> types);

    /**
     * All assessment scores (PRE_TEST / POST_TEST) with the user eagerly
     * fetched, oldest first — used to compute per-student pre→post improvement.
     * Practice plays (modeType null or PRACTICE) are excluded.
     */
    @Query("select s from Score s join fetch s.user "
            + "where s.modeType in ('PRE_TEST','POST_TEST') "
            + "order by s.submittedAt asc")
    List<Score> findAssessmentScoresWithUser();

    /**
     * Every session saved under one of the given challenge types, with the
     * user eagerly fetched, for the session export. Sessions without a user
     * cannot be attributed to a student and are left out.
     */
    @Query("select s from Score s join fetch s.user where s.challengeType in :types")
    List<Score> findSessionsWithUser(@Param("types") Collection<String> types);
}
