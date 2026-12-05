package com.syntaxtype.demo.features.classroom.repository;

import com.syntaxtype.demo.features.classroom.entity.ClassChallenge;
import com.syntaxtype.demo.features.classroom.entity.ClassChallengeAnswer;
import com.syntaxtype.demo.features.classroom.entity.ClassChallengeAttempt;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface ClassChallengeAnswerRepository extends JpaRepository<ClassChallengeAnswer, Long> {

    List<ClassChallengeAnswer> findByAttemptOrderByPositionAsc(ClassChallengeAttempt attempt);

    Optional<ClassChallengeAnswer> findByAttemptAndPosition(ClassChallengeAttempt attempt, int position);

    /** Every answer to the challenge with its round and student, for the export. */
    @Query("select a from ClassChallengeAnswer a join fetch a.attempt t join fetch t.student s left join fetch s.user "
            + "where t.challenge = :challenge order by t.attemptId, a.position")
    List<ClassChallengeAnswer> findByChallenge(@Param("challenge") ClassChallenge challenge);

    // Runs before the attempts are deleted, which these rows point to.
    @Modifying
    @Query("delete from ClassChallengeAnswer a where a.attempt in "
            + "(select t from ClassChallengeAttempt t where t.challenge in :challenges)")
    void deleteByChallengeIn(@Param("challenges") Collection<ClassChallenge> challenges);
}
