package com.syntaxtype.demo.features.translation.repository;

import com.syntaxtype.demo.features.translation.entity.TranslationAttempt;
import com.syntaxtype.demo.features.translation.entity.TranslationAttemptItem;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;

public interface TranslationAttemptItemRepository extends JpaRepository<TranslationAttemptItem, Long> {

    Optional<TranslationAttemptItem> findByAttemptAndPosition(TranslationAttempt attempt, int position);

    List<TranslationAttemptItem> findByAttemptOrderByPositionAsc(TranslationAttempt attempt);

    /** Every checked or shown prompt with its round, player and saved session, for translation_items.csv. */
    @Query("select i from TranslationAttemptItem i join fetch i.attempt a join fetch a.user "
            + "left join fetch a.score order by a.id, i.position")
    List<TranslationAttemptItem> findAllForExport();
}
