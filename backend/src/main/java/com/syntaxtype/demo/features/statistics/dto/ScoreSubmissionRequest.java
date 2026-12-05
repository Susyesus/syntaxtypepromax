package com.syntaxtype.demo.features.statistics.dto;

import lombok.*;

/**
 * Request DTO for submitting game scores.
 * Used by POST /api/scores/{category} endpoint.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ScoreSubmissionRequest {
    /**
     * Words per minute for typing games.
     * Set to 0 for non-typing games.
     */
    private Integer wpm;

    /**
     * Accuracy percentage for typing games.
     * Set to 100 for non-typing games.
     */
    private Integer accuracy;

    /**
     * Raw game score.
     */
    private Integer score;

    /**
     * Time spent in seconds (optional). The study games send at least 1 for
     * any session that was played (SRS v3.0 T6.2 item 5).
     */
    private Integer timeSpent;

    /**
     * Assessment mode: PRE_TEST, PRACTICE, or POST_TEST.
     * Null for casual (non-assessment) plays. Required to compute
     * pre-test → post-test improvement for the research objectives.
     */
    private String modeType;

    /**
     * Session counts (optional, default 0), in one unit per game
     * (SDD 3.1.7 "Uniform counts"): keystrokes in Syntax Sniper, prompts in
     * Translation Terminal, falling items (words, bugs, lines) in Falling Code.
     *   correctCount — units right.
     *   errorCount   — units wrong.
     *   totalCount   — correctCount + errorCount, so errorCount never exceeds it
     *                  (SRS v3.0 T6.2 item 6).
     * These drive error-detection, syntax-recall, and punctuation-accuracy
     * reporting independent of the raw game score.
     */
    private Integer correctCount;
    private Integer totalCount;
    private Integer errorCount;

    /**
     * Per-drill detail for this session, in the order presented (Objective 2.3).
     *
     * Optional. Omitting it stores the session aggregate exactly as before, which
     * is what the game modes that do not yet track per-drill data still do. When
     * present, each entry becomes one drill_attempts row so accuracy, completion
     * time and error distribution stay recoverable per drill instead of only per
     * session.
     */
    private java.util.List<DrillAttemptRequest> drills;

    /**
     * Label of the fixed Pre-Test/Post-Test question set the session played,
     * e.g. "sniper-1a2b3c4d". Optional; kept only for PRE_TEST and POST_TEST.
     */
    private String testSet;

    /**
     * An id the browser makes once per finished session, e.g. a UUID, and
     * sends again on every retry. A second request with an id the account has
     * already used saves nothing and gets the same 200. Optional.
     */
    private String submissionId;

    /**
     * Bug Smasher only: bugs missed this session by error category, keyed by
     * the banks' tags, e.g. {"missing-terminator": 2, "other": 0}. Optional;
     * ignored for every other category. See BugMisses.
     */
    private java.util.Map<String, Integer> bugMisses;

    /**
     * Syntax Sniper Practice only: the tier, 1 to 4, whose drills the round
     * played. Optional; any other value is stored as null. See SniperTiers.
     */
    private Integer tier;

    /**
     * How many times the typing input lost focus while the round was running,
     * e.g. the student switched tabs or clicked outside the game (SRS 3.4
     * Keystroke Capture). Optional; Falling Code sends it. Negative counts are
     * refused for study sessions and stored as null otherwise.
     */
    private Integer focusLosses;

    /**
     * Translation Terminal only: the round the server checked the answers for
     * (POST /api/translation/attempts). When present, the session's counts,
     * time, accuracy and test set come from that round's checked answers, not
     * from this request. See TranslationRounds.applyToSubmission.
     */
    private Long translationAttemptId;
}