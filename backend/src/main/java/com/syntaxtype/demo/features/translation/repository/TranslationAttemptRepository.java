package com.syntaxtype.demo.features.translation.repository;

import com.syntaxtype.demo.features.translation.entity.TranslationAttempt;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;

public interface TranslationAttemptRepository extends JpaRepository<TranslationAttempt, Long> {

    /**
     * The player's own round, locked until the transaction ends, so a retried
     * request and the original can't both show or check the same prompt.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select a from TranslationAttempt a where a.id = :id and a.user.userId = :userId")
    Optional<TranslationAttempt> findOwnedForUpdate(@Param("id") Long id, @Param("userId") Long userId);

    boolean existsByUser_UserId(Long userId);
}
