package com.syntaxtype.demo.features.lesson.controller;

import com.syntaxtype.demo.features.statistics.dto.LeaderboardUpdateResult;
import com.syntaxtype.demo.features.statistics.dto.ScoreSubmissionRequest;
import com.syntaxtype.demo.core.enums.Category;
import com.syntaxtype.demo.core.security.CustomUserDetails;
import com.syntaxtype.demo.features.lesson.repository.DrillAttemptRepository;
import com.syntaxtype.demo.features.lesson.repository.ScoreRepository;
import com.syntaxtype.demo.features.lesson.service.ScoreService;
import com.syntaxtype.demo.features.lesson.service.SniperMetrics;
import com.syntaxtype.demo.features.lesson.service.SniperTiers;
import com.syntaxtype.demo.features.lesson.service.StudySessionRules;
import com.syntaxtype.demo.features.lesson.entity.BugMisses;
import com.syntaxtype.demo.features.lesson.entity.DrillAttempt;
import com.syntaxtype.demo.features.lesson.entity.TokenMisses;
import com.syntaxtype.demo.features.statistics.dto.DrillAttemptRequest;
import com.syntaxtype.demo.features.statistics.service.AchievementEvaluatorService;
import com.syntaxtype.demo.features.statistics.service.LeaderboardService;
import com.syntaxtype.demo.features.statistics.service.UserStatisticsService;
import com.syntaxtype.demo.features.translation.entity.TranslationAttempt;
import com.syntaxtype.demo.features.translation.service.TranslationRounds;
import com.syntaxtype.demo.features.user.entity.User;
import com.syntaxtype.demo.features.user.repository.UserRepository;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import com.syntaxtype.demo.features.lesson.entity.Score;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.regex.Pattern;

@RestController
@RequestMapping("/api/scores")
public class ScoreController {

    /**
     * Upper bound on per-drill rows accepted in one submission (Objective 2.3).
     * A session is 6 drills in Practice and 20 in a Pre/Post-Test; the ceiling
     * is generous enough for any future bank and low enough that a crafted
     * request cannot write unbounded rows into the table the study reads.
     */
    private static final int MAX_DRILLS_PER_SUBMISSION = 200;

    /**
     * The shape of the set labels the games send: lowercase letters, digits and
     * hyphens, starting with a letter. The leading letter also stops a value
     * from being read as a formula when the CSV exports open in a spreadsheet.
     */
    private static final Pattern TEST_SET_LABEL = Pattern.compile("^[a-z][a-z0-9-]{0,63}$");

    /** The shape of the submission ids the browser makes: a UUID, or 16 to 64 letters, digits and hyphens. */
    private static final Pattern SUBMISSION_ID = Pattern.compile("^[A-Za-z0-9-]{16,64}$");

    private final ScoreService scoreService;
    private final ScoreRepository scoreRepository;
    private final DrillAttemptRepository drillAttemptRepository;
    private final LeaderboardService leaderboardService;
    private final UserStatisticsService userStatisticsService;
    private final AchievementEvaluatorService achievementEvaluatorService;
    private final UserRepository userRepository;
    private final StudySessionRules studySessionRules;
    private final SniperTiers sniperTiers;
    private final TranslationRounds translationRounds;

    public ScoreController(ScoreService scoreService,
                           ScoreRepository scoreRepository,
                           DrillAttemptRepository drillAttemptRepository,
                           LeaderboardService leaderboardService,
                           UserStatisticsService userStatisticsService,
                           AchievementEvaluatorService achievementEvaluatorService,
                           UserRepository userRepository,
                           StudySessionRules studySessionRules,
                           SniperTiers sniperTiers,
                           TranslationRounds translationRounds) {
        this.scoreService = scoreService;
        this.scoreRepository = scoreRepository;
        this.drillAttemptRepository = drillAttemptRepository;
        this.leaderboardService = leaderboardService;
        this.userStatisticsService = userStatisticsService;
        this.achievementEvaluatorService = achievementEvaluatorService;
        this.userRepository = userRepository;
        this.studySessionRules = studySessionRules;
        this.sniperTiers = sniperTiers;
        this.translationRounds = translationRounds;
    }
    /**
     * Aggregate of every user's scores — study data, so staff-only. Students
     * read their own history via GET /api/scores/me.
     *
     * The old POST /api/scores and POST /api/scores/falling write endpoints and
     * the GET /api/scores/falling read were removed: the writes set no user and
     * skipped the modeType / drill-cap rules, so any authenticated caller could
     * inject orphan rows into the scores table the study measures, and the
     * frontend never called any of the three. Every score write now goes through
     * POST /api/scores/{category}, which binds the row to the authenticated user.
     */
    @GetMapping
    @PreAuthorize("hasAnyRole('ADMIN','TEACHER')")
    public List<Score> getAllScores() {
        return scoreService.getAllScores();
    }

    /** Returns only the authenticated user's scores, newest first. */
    @GetMapping("/me")
    @PreAuthorize("hasAnyRole('ADMIN','TEACHER','STUDENT','USER')")
    public ResponseEntity<List<Score>> getMyScores(@AuthenticationPrincipal CustomUserDetails userDetails) {
        return ResponseEntity.ok(scoreRepository.findByUserOrderBySubmittedAtDesc(userDetails.getUser()));
    }

    /**
     * The signed-in player's Syntax Sniper Practice tier, their rounds at it so
     * far, and what the next tier needs (SRS T2.2). See SniperTiers.
     */
    @GetMapping("/me/sniper-tier")
    @PreAuthorize("hasAnyRole('ADMIN','TEACHER','STUDENT','USER')")
    @Transactional(readOnly = true)
    public ResponseEntity<SniperTiers.Progress> getMySniperTier(@AuthenticationPrincipal CustomUserDetails userDetails) {
        return ResponseEntity.ok(sniperTiers.progressOf(userDetails.getUser()));
    }

    /**
     * Submit a game score with category.
     * Saves to Score table, updates Leaderboard only if new score is better.
     *
     * A Pre-Test, Practice or Post-Test session must pass StudySessionRules
     * first: 400 for numbers no game sends, 409 when a student's session is out
     * of order. A Translation Terminal session that names its round takes its
     * numbers from the answers the server checked (TranslationRounds). A
     * repeat of an already saved submissionId gets a 200 and saves nothing, so
     * the browser can retry safely.
     *
     * @param category The game category (BUG_SMASHER, SYNTAX_SAVER, CODE_CHALLENGES, etc.)
     * @param request The score submission data
     * @param userDetails The authenticated user from JWT
     * @return LeaderboardUpdateResult with success, isNewBest, and rank
     */
    @PostMapping("/{category}")
    @PreAuthorize("hasAnyRole('ADMIN','TEACHER','STUDENT','USER')")
    @CacheEvict(value = "leaderboard", allEntries = true)
    @Transactional
    public ResponseEntity<LeaderboardUpdateResult> submitScore(
            @PathVariable String category,
            @RequestBody ScoreSubmissionRequest request,
            @AuthenticationPrincipal CustomUserDetails userDetails) {

        // Parse category from path
        Category categoryEnum;
        try {
            categoryEnum = Category.valueOf(category.toUpperCase());
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().build();
        }

        // The principal's User comes from the JWT filter's (closed) persistence
        // context, so it's detached. Re-load a managed instance inside this
        // request's transaction; UserStatistics uses @MapsId and would otherwise
        // throw "detached entity passed to persist" on a user's first session.
        // The row stays locked until the transaction ends, so this account's
        // submissions are checked, numbered and saved one at a time.
        User user = userRepository.findByIdForUpdate(userDetails.getUser().getUserId())
                .orElse(userDetails.getUser());
        String username = user.getUsername();

        // A retry of a session that was already saved, e.g. after the response
        // was lost on the way back. Answer as if it saved, and save nothing.
        String submissionId = acceptedSubmissionId(request.getSubmissionId());
        if (submissionId != null && scoreRepository.existsByUserAndSubmissionId(user, submissionId)) {
            return ResponseEntity.ok(LeaderboardUpdateResult.builder()
                    .success(true).isNewBest(false).rank(null).build());
        }

        // Translation Terminal: the counts, time and test set are the ones the
        // server checked, in place of the game's (SRS T3.1 step 9).
        TranslationAttempt translationRound =
                categoryEnum == Category.CODE_CHALLENGES && request.getTranslationAttemptId() != null
                        ? translationRounds.applyToSubmission(user, request)
                        : null;

        // The study's order and number rules; throws 400 or 409 before anything is written.
        StudySessionRules.Admission admission = studySessionRules.admit(user, categoryEnum, request);
        String modeType = admission.modeType();

        int wpm        = Optional.ofNullable(request.getWpm()).orElse(0);
        int accuracy   = Optional.ofNullable(request.getAccuracy()).orElse(100);
        int rawScore   = Optional.ofNullable(request.getScore()).orElse(0);
        int correct    = Optional.ofNullable(request.getCorrectCount()).orElse(0);
        int total      = Optional.ofNullable(request.getTotalCount()).orElse(0);
        int errors     = Optional.ofNullable(request.getErrorCount()).orElse(0);

        boolean sniper = categoryEnum == Category.SYNTAX_SAVER;
        boolean sniperPractice = SniperTiers.isSniperPractice(categoryEnum.name(), modeType);
        // The rounds before this one, to tell whether this one moves the student up.
        List<Score> earlierRounds = sniperPractice ? sniperTiers.roundsOf(user) : List.of();
        List<DrillAttempt> drillRows = drillRows(request.getDrills(), sniper);

        // Save to Score table (always)
        Score score = new Score();
        score.setScore(rawScore);
        score.setTimeInSeconds(Optional.ofNullable(request.getTimeSpent()).orElse(0));
        score.setChallengeType(categoryEnum.name());
        score.setWpm(wpm);
        score.setAccuracy(accuracy);
        score.setModeType(modeType); // PRE_TEST / PRACTICE / POST_TEST / null
        score.setSessionNo(admission.sessionNo());
        score.setSubmissionId(submissionId);
        score.setCorrectCount(correct);
        score.setTotalCount(total);
        score.setErrorCount(errors);
        score.setTestSet(acceptedTestSet(modeType, request.getTestSet()));
        score.setBugMisses(categoryEnum == Category.BUG_SMASHER ? BugMisses.from(request.getBugMisses()) : null);
        if (sniper) {
            SniperMetrics.Figures figures = SniperMetrics.ofSession(drillRows);
            score.setKpm(figures != null ? figures.kpm() : null);
            score.setTimePerBlankMs(figures != null ? figures.timePerBlankMs() : null);
        }
        score.setTier(SniperTiers.acceptedTier(categoryEnum.name(), modeType, request.getTier()));
        Integer focusLosses = request.getFocusLosses();
        score.setFocusLosses(focusLosses != null && focusLosses >= 0 ? focusLosses : null);
        score.setSubmittedAt(LocalDateTime.now());
        score.setUser(user);
        Score savedScore = scoreService.saveScore(score);

        // Per-drill detail, when the game sends it (Objective 2.3). Persisted
        // after the session so the rows can point at a Score that has an id.
        saveDrillAttempts(savedScore, drillRows);
        if (translationRound != null) translationRounds.link(translationRound, savedScore);

        // Update leaderboard if better — but never for PRACTICE plays. Practice
        // is unlimited training and is documented as keeping no leaderboard
        // record, so letting it set a best would let students grind the board
        // and undercut the Pre-Test/Post-Test assessment. XP, cumulative stats,
        // and badges below are still awarded for practice.
        boolean isPractice = "PRACTICE".equals(modeType);
        LeaderboardUpdateResult result = isPractice
                ? LeaderboardUpdateResult.builder().success(true).isNewBest(false).rank(null).build()
                : leaderboardService.updateLeaderboardIfBetter(
                        username, categoryEnum.leaderboardBoard(), wpm, accuracy, rawScore);

        // Update all cumulative stats (WPM, accuracy, tests taken, time, XP, errors) in one write
        userStatisticsService.recordSession(
                user, wpm, accuracy,
                Optional.ofNullable(request.getTimeSpent()).orElse(0), rawScore, errors);

        // Auto-award any newly triggered achievement badges
        List<String> badges = achievementEvaluatorService.evaluateAndAward(
                user, wpm, accuracy, rawScore);
        result.setAwardedBadges(badges);

        if (sniperPractice) {
            List<Score> rounds = new ArrayList<>(earlierRounds);
            rounds.add(savedScore);
            int tierBefore = SniperTiers.progress(earlierRounds).tier();
            int tierAfter = SniperTiers.progress(rounds).tier();
            result.setSniperTier(tierAfter);
            result.setTierPromoted(tierAfter > tierBefore);
        }

        return ResponseEntity.ok(result);
    }

    /**
     * The set label to store: kept only for Pre-Test and Post-Test sessions and
     * only in the expected shape. Anything else is stored as null rather than
     * rejected, because refusing the request would lose the student's one
     * Pre-Test or Post-Test attempt over a label.
     */
    public static String acceptedTestSet(String modeType, String testSet) {
        boolean isTest = "PRE_TEST".equalsIgnoreCase(modeType) || "POST_TEST".equalsIgnoreCase(modeType);
        if (!isTest || testSet == null) return null;
        return TEST_SET_LABEL.matcher(testSet).matches() ? testSet : null;
    }

    /**
     * The submission id to store, or null when it is missing or malformed. A
     * bad id is dropped rather than rejected, like a bad set label: the session
     * still saves, it just can't be recognised if it is sent again.
     */
    public static String acceptedSubmissionId(String submissionId) {
        if (submissionId == null) return null;
        return SUBMISSION_ID.matcher(submissionId).matches() ? submissionId : null;
    }

    /**
     * The per-drill rows for a session (Objective 2.3), not yet saved.
     *
     * Empty when the client sends no drills — that is the normal path for the
     * game modes that only report a session aggregate, not an error condition.
     * Position is assigned from list order rather than trusted from the client,
     * so two drills cannot claim the same slot in the session.
     */
    private static List<DrillAttempt> drillRows(List<DrillAttemptRequest> drills, boolean sniper) {
        if (drills == null || drills.isEmpty()) return List.of();

        List<DrillAttemptRequest> accepted = drills.size() > MAX_DRILLS_PER_SUBMISSION
                ? drills.subList(0, MAX_DRILLS_PER_SUBMISSION)
                : drills;

        List<DrillAttempt> rows = new ArrayList<>(accepted.size());
        int position = 1;
        for (DrillAttemptRequest d : accepted) {
            DrillAttempt row = new DrillAttempt();
            row.setPosition(position++);
            row.setItemId(d.getItemId());
            row.setTopic(d.getTopic());
            row.setDifficulty(d.getDifficulty());
            row.setCleared(Boolean.TRUE.equals(d.getCleared()));
            row.setTimeMs(Math.max(0, Optional.ofNullable(d.getTimeMs()).orElse(0)));
            row.setMisses(Math.max(0, Optional.ofNullable(d.getMisses()).orElse(0)));
            // A cleared drill has no error to categorise; dropping the category
            // here keeps the error distribution from counting successes.
            row.setErrorCategory(row.isCleared() ? null : d.getErrorCategory());
            if (sniper) recordKeys(row, d);
            rows.add(row);
        }
        return rows;
    }

    /**
     * Syntax Sniper's blank and key counts for one drill (SDD 3.1.3), kept to
     * what a drill can hold: hits from 0 to the blanks, and every blank on a
     * cleared drill. Hits without blanks can't be read, so they are dropped.
     */
    private static void recordKeys(DrillAttempt row, DrillAttemptRequest d) {
        row.setTokenMisses(TokenMisses.from(d.getTokenMisses()));
        if (d.getBlanks() == null) return;
        int blanks = Math.max(0, Math.min(SniperMetrics.MAX_BLANKS, d.getBlanks()));
        row.setBlanks(blanks);
        if (row.isCleared()) row.setHits(blanks);
        else if (d.getHits() != null) row.setHits(Math.max(0, Math.min(blanks, d.getHits())));
    }

    private void saveDrillAttempts(Score session, List<DrillAttempt> rows) {
        if (rows.isEmpty()) return;
        rows.forEach(row -> row.setScore(session));
        drillAttemptRepository.saveAll(rows);
    }


}