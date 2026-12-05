package com.syntaxtype.demo.features.statistics.controller;

import com.syntaxtype.demo.features.statistics.dto.LeaderboardDTO;
import com.syntaxtype.demo.features.statistics.dto.LeaderboardEntry;
import com.syntaxtype.demo.features.user.entity.User;
import com.syntaxtype.demo.core.enums.Category;
import com.syntaxtype.demo.features.statistics.service.LeaderboardService;
import lombok.RequiredArgsConstructor;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Optional;

@RestController
@RequestMapping("/api/leaderboards")
@RequiredArgsConstructor
public class LeaderboardController {
    private final LeaderboardService leaderboardService;

    // ============ Public Leaderboard Display Endpoints ============

    /**
     * Get global top 10 leaderboard across all categories.
     * Shows each user's best entry for the specified metric.
     * 
     * @param metric The metric to rank by: wpm, accuracy, or combined (default)
     * @param page The page number (offset pagination, default 0)
     * @return List of top 10 LeaderboardEntry with ranks
     */
    // sync = true is load-bearing, not a tuning knob. Without it Spring does a
    // non-atomic get / invoke / put, so the instant the entry expires every
    // in-flight request misses at once and they all run the query together
    // against a ten-connection pool. Measured with 40 concurrent readers: all 40
    // stalled on a ~40s cycle, the worst waiting 12s, while the median request
    // was 7ms. sync = true collapses those misses into one load that the rest
    // wait on.
    //
    // It is incompatible with `unless`, which is no loss here: the method returns
    // ResponseEntity.ok(...) and can never be null, so that condition never fired.
    @Cacheable(value = "leaderboard", key = "'global:' + #metric + ':' + #page", sync = true)
    @GetMapping("/global")
    public ResponseEntity<List<LeaderboardEntry>> getGlobalLeaderboard(
            @RequestParam(defaultValue = "combined") String metric,
            @RequestParam(defaultValue = "0") int page) {
        return ResponseEntity.ok(leaderboardService.getGlobalTop10(metric));
    }

    /**
     * Get top 10 leaderboard for a specific category.
     * 
     * @param category The game category
     * @param metric The metric to rank by: wpm, accuracy, or combined (default)
     * @return List of top 10 LeaderboardEntry with ranks
     */
    // Same reasoning as the global board above.
    @Cacheable(value = "leaderboard", key = "'game:' + #category + ':' + #metric", sync = true)
    @GetMapping("/game/{category}")
    public ResponseEntity<List<LeaderboardEntry>> getGameLeaderboard(
            @PathVariable Category category,
            @RequestParam(defaultValue = "combined") String metric) {

        // Bug Smasher's bests are kept on the FALLING_WORDS board (see Category).
        category = category.leaderboardBoard();

        // Score-based (non-typing) games submit no WPM, so WPM/combined ranking
        // would tie everyone at zero — rank them by their raw game score instead,
        // regardless of the requested metric.
        if (!leaderboardService.isTypingCategory(category)) {
            return ResponseEntity.ok(leaderboardService.getTop10ByScore(category));
        }

        return switch (metric.toLowerCase()) {
            case "wpm" -> ResponseEntity.ok(leaderboardService.getTop10ByWpm(category));
            case "accuracy" -> ResponseEntity.ok(leaderboardService.getTop10ByAccuracy(category));
            default -> ResponseEntity.ok(leaderboardService.getTop10ByCombinedScore(category));
        };
    }

    /**
     * Get all rankings for a specific user across all categories.
     * Returns the user's position in each category leaderboard.
     * 
     * @param userId The user ID
     * @return List of LeaderboardEntry for all categories the user has played
     */
    // Same reasoning as the global board above.
    @Cacheable(value = "leaderboard", key = "'user:' + #userId", sync = true)
    @GetMapping("/user/{userId}")
    public ResponseEntity<List<LeaderboardEntry>> getUserRankings(@PathVariable Long userId) {
        return ResponseEntity.ok(leaderboardService.getUserRankings(userId));
    }

    // ============ Admin CRUD Endpoints ============

    @PreAuthorize("hasAnyRole('ADMIN','TEACHER','STUDENT','USER')")
    @GetMapping
    public ResponseEntity<List<LeaderboardDTO>> getAllLeaderboards() {
        return ResponseEntity.ok(leaderboardService.findAll());
    }

    @PreAuthorize("hasAnyRole('ADMIN','TEACHER','STUDENT','USER')")
    @GetMapping("/{leaderboardId}")
    public ResponseEntity<Optional<LeaderboardDTO>> getById(@PathVariable Long leaderboardId) {
        return ResponseEntity.ok(leaderboardService.findByLeaderboardId(leaderboardId));
    }

    @PreAuthorize("hasAnyRole('ADMIN','TEACHER','STUDENT','USER')")
    @GetMapping("/user")
    public ResponseEntity<Optional<LeaderboardDTO>> getByUser(@RequestBody User user) {
        return ResponseEntity.ok(leaderboardService.findByUser(user));
    }

    @PreAuthorize("hasAnyRole('ADMIN','TEACHER','STUDENT','USER')")
    @GetMapping("/words-per-minute/{wpm}")
    public ResponseEntity<List<LeaderboardDTO>> getByWordsPerMinute(@PathVariable Integer wpm) {
        return ResponseEntity.ok(leaderboardService.findByWordsPerMinute(wpm));
    }

    @PreAuthorize("hasAnyRole('ADMIN','TEACHER','STUDENT','USER')")
    @GetMapping("/accuracy/{accuracy}")
    public ResponseEntity<List<LeaderboardDTO>> getByAccuracy(@PathVariable Integer accuracy) {
        return ResponseEntity.ok(leaderboardService.findByAccuracy(accuracy));
    }

    @PreAuthorize("hasAnyRole('ADMIN','TEACHER','STUDENT','USER')")
    @GetMapping("/total-words-typed/{totalWordsTyped}")
    public ResponseEntity<List<LeaderboardDTO>> getByTotalWordsTyped(@PathVariable Integer totalWordsTyped) {
        return ResponseEntity.ok(leaderboardService.findByTotalWordsTyped(totalWordsTyped));
    }

    @PreAuthorize("hasAnyRole('ADMIN','TEACHER','STUDENT','USER')")
    @GetMapping("/total-time-spent/{totalTimeSpent}")
    public ResponseEntity<List<LeaderboardDTO>> getByTotalTimeSpent(@PathVariable Integer totalTimeSpent) {
        return ResponseEntity.ok(leaderboardService.findByTotalTimeSpent(totalTimeSpent));
    }

    @PreAuthorize("hasAnyRole('ADMIN','TEACHER','STUDENT','USER')")
    @GetMapping("/category/{category}")
    public ResponseEntity<List<LeaderboardDTO>> getByCategory(@PathVariable Category category) {
        return ResponseEntity.ok(leaderboardService.findByCategory(category.leaderboardBoard()));
    }

    @PreAuthorize("hasRole('ADMIN')")
    @PostMapping
    public ResponseEntity<LeaderboardDTO> createLeaderboard(@RequestBody LeaderboardDTO leaderboardDTO, @RequestParam Long userId) {
        User user = new User();
        user.setUserId(userId);
        return ResponseEntity.ok(leaderboardService.save(leaderboardDTO, user));
    }

    @PreAuthorize("hasRole('ADMIN')")
    @PatchMapping("/{leaderboardId}/words-per-minute")
    public ResponseEntity<LeaderboardDTO> updateWordsPerMinute(@PathVariable Long leaderboardId, @RequestParam Integer newWpm) {
        LeaderboardDTO updated = leaderboardService.updateWordsPerMinute(leaderboardId, newWpm);
        if (updated != null) {
            return ResponseEntity.ok(updated);
        }
        return ResponseEntity.notFound().build();
    }

    @PreAuthorize("hasRole('ADMIN')")
    @PatchMapping("/{leaderboardId}/accuracy")
    public ResponseEntity<LeaderboardDTO> updateAccuracy(@PathVariable Long leaderboardId, @RequestParam Integer newAccuracy) {
        LeaderboardDTO updated = leaderboardService.updateAccuracy(leaderboardId, newAccuracy);
        if (updated != null) {
            return ResponseEntity.ok(updated);
        }
        return ResponseEntity.notFound().build();
    }

    @PreAuthorize("hasRole('ADMIN')")
    @PatchMapping("/{leaderboardId}/total-words-typed")
    public ResponseEntity<LeaderboardDTO> updateTotalWordsTyped(@PathVariable Long leaderboardId, @RequestParam Integer newTotalWordsTyped) {
        LeaderboardDTO updated = leaderboardService.updateTotalWordsTyped(leaderboardId, newTotalWordsTyped);
        if (updated != null) {
            return ResponseEntity.ok(updated);
        }
        return ResponseEntity.notFound().build();
    }

    @PreAuthorize("hasRole('ADMIN')")
    @PatchMapping("/{leaderboardId}/total-time-spent")
    public ResponseEntity<LeaderboardDTO> updateTotalTimeSpent(@PathVariable Long leaderboardId, @RequestParam Integer newTotalTimeSpent) {
        LeaderboardDTO updated = leaderboardService.updateTotalTimeSpent(leaderboardId, newTotalTimeSpent);
        if (updated != null) {
            return ResponseEntity.ok(updated);
        }
        return ResponseEntity.notFound().build();
    }

    @PreAuthorize("hasRole('ADMIN')")
    @PatchMapping("/{leaderboardId}/category")
    public ResponseEntity<LeaderboardDTO> updateCategory(@PathVariable Long leaderboardId, @RequestParam Category newCategory) {
        LeaderboardDTO updated = leaderboardService.updateCategory(leaderboardId, newCategory);
        if (updated != null) {
            return ResponseEntity.ok(updated);
        }
        return ResponseEntity.notFound().build();
    }

    @PreAuthorize("hasRole('ADMIN')")
    @DeleteMapping("/{id}")
    public ResponseEntity<Void> deleteById(@PathVariable Long id) {
        leaderboardService.deleteById(id);
        return ResponseEntity.noContent().build();
    }
}
