package com.syntaxtype.demo.features.classroom.repository;

import com.syntaxtype.demo.features.classroom.entity.ClassChallenge;
import com.syntaxtype.demo.features.classroom.entity.ClassChallengeAttempt;
import com.syntaxtype.demo.features.user.entity.Student;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface ClassChallengeAttemptRepository extends JpaRepository<ClassChallengeAttempt, Long> {

    long countByChallengeAndStudent(ClassChallenge challenge, Student student);

    /** The student's server-checked round of this challenge that hasn't had its last answer yet, if any. */
    Optional<ClassChallengeAttempt> findFirstByChallengeAndStudentAndCheckedOnServerTrueAndCompletedAtIsNullOrderByAttemptIdDesc(
            ClassChallenge challenge, Student student);

    boolean existsByChallengeAndStudentAndCheckedOnServerTrueAndCompletedAtIsNull(ClassChallenge challenge, Student student);

    // Locks the round so a repeated show or check can't run alongside the first.
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select a from ClassChallengeAttempt a where a.attemptId = :id and a.challenge = :challenge and a.student = :student")
    Optional<ClassChallengeAttempt> findRoundForUpdate(@Param("id") Long id,
                                                       @Param("challenge") ClassChallenge challenge,
                                                       @Param("student") Student student);

    /** Every attempt at the challenge in the order they began, for numbering each student's attempts. */
    @EntityGraph(attributePaths = {"student", "student.user"})
    List<ClassChallengeAttempt> findByChallengeOrderByAttemptIdAsc(ClassChallenge challenge);

    @EntityGraph(attributePaths = {"student", "student.user"})
    List<ClassChallengeAttempt> findByChallengeOrderBySubmittedAtDescAttemptIdDesc(ClassChallenge challenge);

    @Modifying
    @Query("delete from ClassChallengeAttempt a where a.challenge in :challenges")
    void deleteByChallengeIn(@Param("challenges") Collection<ClassChallenge> challenges);
}
