package com.syntaxtype.demo.features.statistics.controller;

import com.syntaxtype.demo.features.lesson.entity.BugMisses;
import com.syntaxtype.demo.features.lesson.entity.DrillAttempt;
import com.syntaxtype.demo.features.lesson.entity.TokenMisses;
import com.syntaxtype.demo.features.lesson.entity.Score;
import com.syntaxtype.demo.features.lesson.repository.DrillAttemptRepository;
import com.syntaxtype.demo.features.lesson.repository.ScoreRepository;
import com.syntaxtype.demo.features.lesson.service.SniperMetrics;
import com.syntaxtype.demo.features.user.entity.User;
import com.syntaxtype.demo.features.statistics.dto.AnalyticsProgressDTO;
import com.syntaxtype.demo.features.statistics.entity.StudentAchievements;
import com.syntaxtype.demo.features.statistics.entity.UserStatistics;
import com.syntaxtype.demo.features.statistics.repository.StudentAchievementsRepository;
import com.syntaxtype.demo.features.statistics.repository.UserStatisticsRepository;
import com.syntaxtype.demo.features.translation.entity.TranslationAttempt;
import com.syntaxtype.demo.features.translation.entity.TranslationAttemptItem;
import com.syntaxtype.demo.features.translation.repository.TranslationAttemptItemRepository;
import com.syntaxtype.demo.features.user.entity.Student;
import com.syntaxtype.demo.features.user.repository.StudentRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;

@RestController
@RequestMapping("/api/analytics")
@RequiredArgsConstructor
public class AnalyticsController {

    private final StudentRepository studentRepository;
    private final UserStatisticsRepository userStatisticsRepository;
    private final ScoreRepository scoreRepository;
    private final DrillAttemptRepository drillAttemptRepository;
    private final StudentAchievementsRepository studentAchievementsRepository;
    private final TranslationAttemptItemRepository translationAttemptItemRepository;

    // Games whose objectives are measured via pre/post assessment.
    private static final Map<String, String> GAME_LABELS = new LinkedHashMap<>() {{
        put("BUG_SMASHER", "Bug Smasher (Falling Code)");
        put("SYNTAX_SAVER", "Syntax Sniper");
        put("CODE_CHALLENGES", "Translation Terminal");
    }};

    // The labels the study games' sessions are saved under: each game's own,
    // and FALLING_WORDS for Bug Smasher sessions saved before December 2026.
    private static final List<String> STUDY_CHALLENGE_TYPES =
            Stream.concat(GAME_LABELS.keySet().stream(), Stream.of("FALLING_WORDS")).toList();

    /**
     * The one pattern every exported timestamp uses, day first (SRS v3.0 T6.2
     * item 3, SDD 3.1.7). The MVP data flagged "POST before PRE" on 90 of 90
     * pairs because two exports wrote their dates differently.
     */
    private static final DateTimeFormatter EXPORT_TIME = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm:ss");

    /**
     * The game a score belongs to. Bug Smasher saved its scores as
     * FALLING_WORDS until December 2026, and only Bug Smasher ever saved
     * FALLING_WORDS rows with a test mode, so those rows are reported with
     * BUG_SMASHER. A student whose Pre-Test predates the change and whose
     * Post-Test follows it still gets one row with both.
     */
    static String gameOf(String challengeType) {
        return "FALLING_WORDS".equals(challengeType) ? "BUG_SMASHER" : challengeType;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Lifetime aggregate export (existing) + badge count
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * GET /api/analytics/students.csv
     * UTF-8 CSV of every student's profile + lifetime statistics + badges earned.
     */
    @GetMapping("/students.csv")
    @PreAuthorize("hasAnyRole('ADMIN','TEACHER')")
    @Transactional(readOnly = true)
    public ResponseEntity<byte[]> exportStudentsCsv() {
        List<Student> students = studentRepository.findAll();

        Map<Long, UserStatistics> statsById = userStatisticsRepository.findAll().stream()
                .filter(us -> us.getUser() != null)
                .collect(Collectors.toMap(
                        us -> us.getUser().getUserId(),
                        us -> us,
                        (a, b) -> a));

        Map<Long, Long> badgesById = badgeCountsByUserId();

        StringBuilder csv = new StringBuilder();
        csv.append("Name,Username,University Email,Course,Year Level,Class,Section,"
                + "Best WPM,Accuracy (%),Tests Taken,Total Errors,Total Time (sec),Lifetime XP,Badges Earned\n");

        for (Student s : students) {
            Long uid = s.getUser() != null ? s.getUser().getUserId() : null;
            UserStatistics us = uid != null ? statsById.get(uid) : null;

            csv.append(csv(nameOf(s))).append(',');
            csv.append(csv(s.getUser() != null ? s.getUser().getUsername() : "")).append(',');
            csv.append(csv(s.getUniversityEmail())).append(',');
            csv.append(csv(s.getCourse())).append(',');
            csv.append(csv(s.getYearLevel())).append(',');
            csv.append(csv(s.getClassName())).append(',');
            csv.append(csv(s.getSection())).append(',');
            csv.append(us != null && us.getWordsPerMinute()  != null ? us.getWordsPerMinute()  : 0).append(',');
            csv.append(us != null && us.getAccuracy()        != null ? us.getAccuracy()        : 0).append(',');
            csv.append(us != null && us.getTotalTestsTaken() != null ? us.getTotalTestsTaken() : 0).append(',');
            csv.append(us != null && us.getTotalErrors()     != null ? us.getTotalErrors()     : 0).append(',');
            csv.append(us != null && us.getTotalTimeSpent()  != null ? us.getTotalTimeSpent()  : 0).append(',');
            csv.append(us != null && us.getLifetimeXp()      != null ? us.getLifetimeXp()      : 0).append(',');
            csv.append(uid != null ? badgesById.getOrDefault(uid, 0L) : 0L).append('\n');
        }

        return csvResponse(csv.toString(), "students_analytics.csv");
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Pre-test → Post-test progress (new) — the core objective measurement
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * GET /api/analytics/progress
     * Per-game pre→post improvement for the three objective game modes, with a
     * cohort summary plus per-student rows. Used by the Teacher dashboard.
     */
    @GetMapping("/progress")
    @PreAuthorize("hasAnyRole('ADMIN','TEACHER')")
    @Transactional(readOnly = true)
    public ResponseEntity<List<AnalyticsProgressDTO>> progress() {
        return ResponseEntity.ok(buildProgress());
    }

    /** GET /api/analytics/progress.csv — same data, flat CSV for download. */
    @GetMapping("/progress.csv")
    @PreAuthorize("hasAnyRole('ADMIN','TEACHER')")
    @Transactional(readOnly = true)
    public ResponseEntity<byte[]> progressCsv() {
        StringBuilder csv = new StringBuilder();
        csv.append("Game,Name,Username,Section,Pre Score,Post Score,"
                + "Pre Accuracy (%),Post Accuracy (%),Accuracy Improvement (pp),"
                + "Pre Attempts,Post Attempts,Pre Test Set,Post Test Set\n");

        for (AnalyticsProgressDTO game : buildProgress()) {
            for (AnalyticsProgressDTO.StudentRow r : game.getRows()) {
                csv.append(csv(game.getLabel())).append(',');
                csv.append(csv(r.getName())).append(',');
                csv.append(csv(r.getUsername())).append(',');
                csv.append(csv(r.getSection())).append(',');
                csv.append(r.getPreScore()  != null ? r.getPreScore()  : "").append(',');
                csv.append(r.getPostScore() != null ? r.getPostScore() : "").append(',');
                csv.append(r.getPrePercent()  != null ? r.getPrePercent()  : "").append(',');
                csv.append(r.getPostPercent() != null ? r.getPostPercent() : "").append(',');
                csv.append(r.getImprovementPercent() != null ? r.getImprovementPercent() : "").append(',');
                csv.append(r.getPreAttempts()).append(',');
                csv.append(r.getPostAttempts()).append(',');
                csv.append(csv(r.getPreTestSet())).append(',');
                csv.append(csv(r.getPostTestSet())).append('\n');
            }
        }

        return csvResponse(csv.toString(), "progress_pre_post.csv");
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Per-drill detail (Objective 2.3)
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * GET /api/analytics/drills.csv
     *
     * One row per drill attempted, rather than one row per session. This is what
     * makes the error distribution in Objective 2.3 recoverable: grouping the
     * rows by Topic or Error Category gives where students go wrong, and Time
     * (ms) gives the per-drill completion time the aggregate never stored.
     *
     * Rows only exist for sessions whose game sent per-drill detail, so a cohort
     * that played before this shipped exports as an empty body with headers —
     * deliberately, because inventing rows from the session aggregate would put
     * fabricated per-drill figures into the study data.
     *
     * Syntax Sniper drills saved since December 2026 also have their blanks,
     * hits, wrong keys by token, and the figures SniperMetrics works out from
     * them (SDD 3.1.3), plus the Practice tier the round was played at. Those
     * cells are empty on older rows and on the other games' drills.
     */
    @GetMapping("/drills.csv")
    @PreAuthorize("hasAnyRole('ADMIN','TEACHER')")
    @Transactional(readOnly = true)
    public ResponseEntity<byte[]> drillsCsv() {
        List<DrillAttempt> attempts = drillAttemptRepository.findAllWithSessionAndUser();
        Map<Long, Student> studentsById = studentsByUserId();

        StringBuilder csv = new StringBuilder();
        csv.append("Game,Name,Username,Section,Mode,Session,Submitted At,"
                + "Position,Drill Id,Topic,Difficulty,Cleared,Time (ms),Misses,Error Category,Test Set,"
                + "Tier,Blanks,Hits,Keystroke Accuracy (%),Completion Time (ms),Time per Blank (ms),KPM,"
                + "Token Misses (Semicolon),Token Misses (Comma),Token Misses (Brace),"
                + "Token Misses (Parenthesis),Token Misses (Other)\n");

        for (DrillAttempt d : attempts) {
            Score s = d.getScore();
            User u = s.getUser();
            Long uid = u != null ? u.getUserId() : null;
            Student st = uid != null ? studentsById.get(uid) : null;

            String game = gameOf(s.getChallengeType());
            csv.append(csv(GAME_LABELS.getOrDefault(game, game))).append(',');
            csv.append(csv(nameOf(st))).append(',');
            csv.append(csv(u != null ? u.getUsername() : "")).append(',');
            csv.append(csv(st != null ? st.getSection() : "")).append(',');
            csv.append(csv(s.getModeType() != null ? s.getModeType() : "")).append(',');
            csv.append(s.getId()).append(',');
            csv.append(exportTime(s.getSubmittedAt())).append(',');
            csv.append(d.getPosition()).append(',');
            csv.append(csv(d.getItemId())).append(',');
            csv.append(csv(d.getTopic())).append(',');
            csv.append(csv(d.getDifficulty())).append(',');
            csv.append(d.isCleared() ? "yes" : "no").append(',');
            csv.append(d.getTimeMs()).append(',');
            csv.append(d.getMisses()).append(',');
            csv.append(csv(d.getErrorCategory())).append(',');
            csv.append(csv(s.getTestSet())).append(',');
            csv.append(blankIfNull(s.getTier())).append(',');
            appendSniperFigures(csv, d);
            appendTokenMisses(csv, d.getTokenMisses());
            csv.append('\n');
        }

        return csvResponse(csv.toString(), "drill_attempts.csv");
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Translation Terminal answers (SRS T3.1 step 8, T6.2 item 7)
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * GET /api/analytics/translation-items.csv
     *
     * One row per prompt shown in a Translation Terminal round played against
     * the server: the prompt, the answer as typed and as compared, the result
     * (correct, wrong or timed out), the time by the server's clock, and the
     * first wrong token. Session and Session No are blank for a round the
     * student left before it was saved; its answers stay, because they were
     * checked. Session matches drills.csv's and sessions.csv's.
     */
    @GetMapping("/translation-items.csv")
    @PreAuthorize("hasAnyRole('ADMIN','TEACHER')")
    @Transactional(readOnly = true)
    public ResponseEntity<byte[]> translationItemsCsv() {
        List<TranslationAttemptItem> rows = translationAttemptItemRepository.findAllForExport();
        Map<Long, Student> studentsById = studentsByUserId();

        StringBuilder csv = new StringBuilder();
        csv.append("Name,Username,Section,Mode,Session,Session No,Submitted At,Round,Round Started At,Bank,"
                + "Test Set,Position,Prompt Id,Topic,Difficulty,Prompt,Shown At,Answered At,Time (ms),Result,"
                + "Submitted Answer,Normalised Answer,Matched Answer,Wrong Token No,Found,Expected\n");

        for (TranslationAttemptItem i : rows) {
            TranslationAttempt a = i.getAttempt();
            User u = a.getUser();
            Student st = studentsById.get(u.getUserId());
            Score s = a.getScore();

            csv.append(csv(nameOf(st))).append(',');
            csv.append(csv(u.getUsername())).append(',');
            csv.append(csv(st != null ? st.getSection() : "")).append(',');
            csv.append(csv(a.getMode())).append(',');
            csv.append(s != null ? s.getId().toString() : "").append(',');
            csv.append(s != null ? blankIfNull(s.getSessionNo()) : "").append(',');
            csv.append(s != null ? exportTime(s.getSubmittedAt()) : "").append(',');
            csv.append(a.getId()).append(',');
            csv.append(exportTime(a.getStartedAt())).append(',');
            csv.append(BANK_LABELS.getOrDefault(a.getBankSource(), a.getBankSource())).append(',');
            csv.append(csv(a.getTestSet())).append(',');
            csv.append(i.getPosition() + 1).append(',');
            csv.append(csv(i.getItemId())).append(',');
            csv.append(csv(i.getTopic())).append(',');
            csv.append(csv(i.getDifficulty())).append(',');
            csv.append(csv(i.getPrompt())).append(',');
            csv.append(exportTime(i.getShownAt())).append(',');
            csv.append(exportTime(i.getCheckedAt())).append(',');
            csv.append(blankIfNull(i.getElapsedMs())).append(',');
            csv.append(i.getResult() != null ? RESULT_LABELS.get(i.getResult()) : "not answered").append(',');
            csv.append(csv(i.getSubmittedAnswer())).append(',');
            csv.append(csv(i.getNormalisedAnswer())).append(',');
            csv.append(matchedAnswerLabel(i.getMatchedAnswer())).append(',');
            csv.append(i.getMismatchIndex() != null ? Integer.toString(i.getMismatchIndex() + 1) : "").append(',');
            csv.append(csv(i.getMismatchFound())).append(',');
            csv.append(csv(i.getMismatchExpected()));
            csv.append('\n');
        }

        return csvResponse(csv.toString(), "translation_items.csv");
    }

    private static final Map<String, String> BANK_LABELS = Map.of(
            "BUILT_IN", "built-in",
            "DATABASE", "faculty");

    private static final Map<TranslationAttemptItem.Result, String> RESULT_LABELS = Map.of(
            TranslationAttemptItem.Result.CORRECT, "correct",
            TranslationAttemptItem.Result.WRONG, "wrong",
            TranslationAttemptItem.Result.TIMED_OUT, "timed out");

    private static String matchedAnswerLabel(Integer matched) {
        if (matched == null) return "";
        return matched == 0 ? "expected" : "variant " + matched;
    }

    /** Server times are Instants; shown in the server's zone, like the LocalDateTimes the other columns hold. */
    private static String exportTime(Instant t) {
        return t == null ? "" : exportTime(LocalDateTime.ofInstant(t, ZoneId.systemDefault()));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Per-session detail (SRS v3.0 T6.2)
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * GET /api/analytics/sessions.csv
     *
     * One row per saved session of the three study games: every Pre-Test,
     * Practice round and Post-Test, with the fields SRS v3.0 T6.2 item 1 asks
     * for, Bug Smasher's missed bugs by category (item 7), and the label each
     * row was saved under, so Bug Smasher rows stay separable from
     * FALLING_WORDS ones (item 4). Session matches drills.csv's Session column.
     *
     * Rows are grouped by student, then game, oldest first. Session No counts a
     * student's sessions of one mode in one game in the order they were saved:
     * Practice 1, 2, 3 and so on, and 2 for a test retaken after a teacher
     * reset. Sessions saved since December 2026 store the number they got when
     * they were saved (StudySessionRules); older ones get it worked out from
     * the rows, the same way, so both kinds count in one sequence.
     *
     * Syntax Sniper sessions saved since December 2026 also have their KPM and
     * time per blank (SDD 3.1.3), Practice rounds their tier, and Accuracy is
     * keystroke accuracy. Older Syntax Sniper rows' Accuracy is drills cleared.
     */
    @GetMapping("/sessions.csv")
    @PreAuthorize("hasAnyRole('ADMIN','TEACHER')")
    @Transactional(readOnly = true)
    public ResponseEntity<byte[]> sessionsCsv() {
        List<Score> sessions = new ArrayList<>(scoreRepository.findSessionsWithUser(STUDY_CHALLENGE_TYPES));
        sessions.sort(Comparator.comparing(Score::getSubmittedAt, Comparator.nullsFirst(Comparator.naturalOrder()))
                .thenComparing(Score::getId));
        Map<Long, Integer> sessionNo = sessionNumbers(sessions);

        // A stable sort, so each student's sessions of a game stay oldest first.
        List<String> games = new ArrayList<>(GAME_LABELS.keySet());
        sessions.sort(Comparator
                .comparing((Score s) -> s.getUser().getUsername(), Comparator.nullsFirst(Comparator.naturalOrder()))
                .thenComparingInt(s -> games.indexOf(gameOf(s.getChallengeType()))));

        Map<Long, Student> studentsById = studentsByUserId();

        StringBuilder csv = new StringBuilder();
        csv.append("Game,Challenge Type,Name,Username,Section,Mode,Session,Session No,Submitted At,"
                + "Score,Accuracy (%),WPM,Correct,Errors,Total,Time (s),"
                + "Missed Bugs (Missing Terminator),Missed Bugs (Mismatched Delimiter),"
                + "Missed Bugs (Incorrect Keyword),Missed Bugs (Malformed Declaration),"
                + "Missed Bugs (Wrong Operator),Missed Bugs (Other),Test Set,"
                + "KPM,Time per Blank (ms),Tier\n");

        for (Score s : sessions) {
            User u = s.getUser();
            Student st = studentsById.get(u.getUserId());
            Integer no = s.getSessionNo() != null ? s.getSessionNo() : sessionNo.get(s.getId());

            csv.append(csv(GAME_LABELS.get(gameOf(s.getChallengeType())))).append(',');
            csv.append(csv(s.getChallengeType())).append(',');
            csv.append(csv(nameOf(st))).append(',');
            csv.append(csv(u.getUsername())).append(',');
            csv.append(csv(st != null ? st.getSection() : "")).append(',');
            csv.append(csv(s.getModeType())).append(',');
            csv.append(s.getId()).append(',');
            csv.append(no != null ? no.toString() : "").append(',');
            csv.append(exportTime(s.getSubmittedAt())).append(',');
            csv.append(s.getScore()).append(',');
            csv.append(s.getAccuracy()).append(',');
            csv.append(plain(s.getWpm())).append(',');
            csv.append(s.getCorrectCount()).append(',');
            csv.append(s.getErrorCount()).append(',');
            csv.append(s.getTotalCount()).append(',');
            csv.append(s.getTimeInSeconds()).append(',');
            appendBugMisses(csv, s.getBugMisses());
            csv.append(csv(s.getTestSet())).append(',');
            csv.append(s.getKpm() != null ? plain(s.getKpm()) : "").append(',');
            csv.append(blankIfNull(s.getTimePerBlankMs())).append(',');
            csv.append(blankIfNull(s.getTier())).append('\n');
        }

        return csvResponse(csv.toString(), "sessions.csv");
    }

    /**
     * Each session's number among the same student's sessions of the same mode
     * in the same game, given the sessions oldest first. A session saved before
     * modes existed has no mode, so it gets no number.
     */
    private static Map<Long, Integer> sessionNumbers(List<Score> oldestFirst) {
        Map<String, Integer> counts = new HashMap<>();
        Map<Long, Integer> numbers = new HashMap<>();
        for (Score s : oldestFirst) {
            if (s.getModeType() == null) continue;
            String key = s.getUser().getUserId() + "|" + gameOf(s.getChallengeType()) + "|" + s.getModeType();
            numbers.put(s.getId(), counts.merge(key, 1, Integer::sum));
        }
        return numbers;
    }

    /** The six missed-bug counts, or six empty cells when none were recorded. */
    private static void appendBugMisses(StringBuilder csv, BugMisses m) {
        Integer[] counts = m == null
                ? new Integer[6]
                : new Integer[] {
                        m.getMissingTerminator(), m.getMismatchedDelimiter(), m.getIncorrectKeyword(),
                        m.getMalformedDeclaration(), m.getWrongOperator(), m.getOther() };
        for (Integer n : counts) {
            csv.append(n != null ? n.toString() : "").append(',');
        }
    }

    /**
     * A Syntax Sniper drill's blanks, hits and the figures SniperMetrics works
     * out from them, or six empty cells when the row has no blanks or hits.
     */
    private static void appendSniperFigures(StringBuilder csv, DrillAttempt d) {
        SniperMetrics.Figures f = SniperMetrics.ofDrill(d);
        if (f == null) {
            csv.append(",,,,,,");
            return;
        }
        csv.append(f.blanks()).append(',');
        csv.append(f.hits()).append(',');
        csv.append(f.accuracy()).append(',');
        csv.append(f.completionMs()).append(',');
        csv.append(blankIfNull(f.timePerBlankMs())).append(',');
        csv.append(f.kpm() != null ? plain(f.kpm()) : "").append(',');
    }

    /** The five wrong-key counts by token, or five empty cells when none were recorded. */
    private static void appendTokenMisses(StringBuilder csv, TokenMisses m) {
        Integer[] counts = m == null
                ? new Integer[5]
                : new Integer[] { m.getSemicolon(), m.getComma(), m.getBrace(), m.getParenthesis(), m.getOther() };
        for (int i = 0; i < counts.length; i++) {
            if (i > 0) csv.append(',');
            csv.append(blankIfNull(counts[i]));
        }
    }

    private static String blankIfNull(Integer n) {
        return n != null ? n.toString() : "";
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Internal computation
    // ─────────────────────────────────────────────────────────────────────────

    private List<AnalyticsProgressDTO> buildProgress() {
        List<Score> scores = scoreRepository.findAssessmentScoresWithUser();
        Map<Long, Student> studentsById = studentsByUserId();

        // game -> userId -> Agg(pre/post best)
        Map<String, Map<Long, Agg>> byGame = new LinkedHashMap<>();
        GAME_LABELS.keySet().forEach(g -> byGame.put(g, new LinkedHashMap<>()));

        for (Score s : scores) {
            String game = gameOf(s.getChallengeType());
            if (!byGame.containsKey(game) || s.getUser() == null) continue;
            Long uid = s.getUser().getUserId();
            Agg agg = byGame.get(game).computeIfAbsent(uid, k -> new Agg());
            boolean pre = "PRE_TEST".equals(s.getModeType());
            if (pre) {
                agg.preAttempts++;
                agg.preScore = Math.max(agg.preScore, s.getScore());
                agg.prePercent = Math.max(agg.prePercent, s.getAccuracy());
                agg.hasPre = true;
                if (s.getTestSet() != null) agg.preSets.add(s.getTestSet());
            } else { // POST_TEST (query only returns PRE/POST)
                agg.postAttempts++;
                agg.postScore = Math.max(agg.postScore, s.getScore());
                agg.postPercent = Math.max(agg.postPercent, s.getAccuracy());
                agg.hasPost = true;
                if (s.getTestSet() != null) agg.postSets.add(s.getTestSet());
            }
        }

        List<AnalyticsProgressDTO> out = new ArrayList<>();
        for (Map.Entry<String, String> game : GAME_LABELS.entrySet()) {
            Map<Long, Agg> perUser = byGame.get(game.getKey());

            List<AnalyticsProgressDTO.StudentRow> rows = new ArrayList<>();
            int both = 0;
            double sumPre = 0, sumPost = 0, sumImp = 0, sumPreScore = 0, sumPostScore = 0;

            for (Map.Entry<Long, Agg> e : perUser.entrySet()) {
                Student st = studentsById.get(e.getKey());
                Agg a = e.getValue();
                Integer imp = (a.hasPre && a.hasPost) ? (a.postPercent - a.prePercent) : null;

                rows.add(AnalyticsProgressDTO.StudentRow.builder()
                        .name(st != null ? nameOf(st) : "User #" + e.getKey())
                        .username(st != null && st.getUser() != null ? st.getUser().getUsername() : "")
                        .section(st != null ? st.getSection() : "")
                        .preScore(a.hasPre ? a.preScore : null)
                        .postScore(a.hasPost ? a.postScore : null)
                        .prePercent(a.hasPre ? a.prePercent : null)
                        .postPercent(a.hasPost ? a.postPercent : null)
                        .improvementPercent(imp)
                        .preAttempts(a.preAttempts)
                        .postAttempts(a.postAttempts)
                        .preTestSet(String.join(" | ", a.preSets))
                        .postTestSet(String.join(" | ", a.postSets))
                        .build());

                if (a.hasPre && a.hasPost) {
                    both++;
                    sumPre += a.prePercent;
                    sumPost += a.postPercent;
                    sumImp += (a.postPercent - a.prePercent);
                    sumPreScore += a.preScore;
                    sumPostScore += a.postScore;
                }
            }

            out.add(AnalyticsProgressDTO.builder()
                    .game(game.getKey())
                    .label(game.getValue())
                    .studentsAssessed(both)
                    .avgPrePercent(both == 0 ? 0 : round1(sumPre / both))
                    .avgPostPercent(both == 0 ? 0 : round1(sumPost / both))
                    .avgImprovementPercent(both == 0 ? 0 : round1(sumImp / both))
                    .avgPreScore(both == 0 ? 0 : round1(sumPreScore / both))
                    .avgPostScore(both == 0 ? 0 : round1(sumPostScore / both))
                    .rows(rows)
                    .build());
        }
        return out;
    }

    /** Per-user mutable accumulator for one game's pre/post bests. */
    private static class Agg {
        boolean hasPre, hasPost;
        int preScore, postScore, prePercent, postPercent, preAttempts, postAttempts;
        final Set<String> preSets = new LinkedHashSet<>();
        final Set<String> postSets = new LinkedHashSet<>();
    }

    private Map<Long, Long> badgeCountsByUserId() {
        Map<Long, Long> counts = new LinkedHashMap<>();
        for (StudentAchievements sa : studentAchievementsRepository.findAll()) {
            Student st = sa.getStudent();
            Long uid = (st != null && st.getUser() != null) ? st.getUser().getUserId() : null;
            if (uid != null) counts.merge(uid, 1L, Long::sum);
        }
        return counts;
    }

    /** Student profiles by user id, for names and sections. */
    private Map<Long, Student> studentsByUserId() {
        return studentRepository.findAll().stream()
                .filter(s -> s.getUser() != null)
                .collect(Collectors.toMap(s -> s.getUser().getUserId(), s -> s, (a, b) -> a));
    }

    /** "First Last"; empty for a player with no student profile, such as a teacher. */
    private static String nameOf(Student st) {
        return st == null ? "" : st.getFirstName() + " " + st.getLastName();
    }

    private static String exportTime(LocalDateTime t) {
        return t == null ? "" : EXPORT_TIME.format(t);
    }

    /** A whole number without a trailing ".0", the way the database shows it. */
    private static String plain(double v) {
        return v == Math.rint(v) && !Double.isInfinite(v) ? Long.toString((long) v) : Double.toString(v);
    }

    private static double round1(double v) {
        return Math.round(v * 10.0) / 10.0;
    }

    private ResponseEntity<byte[]> csvResponse(String content, String filename) {
        byte[] body = content.getBytes(StandardCharsets.UTF_8);
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.parseMediaType("text/csv; charset=UTF-8"));
        headers.set(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + filename + "\"");
        headers.setContentLength(body.length);
        return ResponseEntity.ok().headers(headers).body(body);
    }

    /**
     * One CSV cell. Names and sections are typed by students, and a cell that
     * starts with = + - @ (or a tab or carriage return) runs as a formula when
     * the file opens in a spreadsheet, so it gets a leading ' to stay text. A
     * cell with a comma, quote or line break is quoted.
     */
    private static String csv(String value) {
        if (value == null) return "";
        String text = !value.isEmpty() && "=+-@\t\r".indexOf(value.charAt(0)) >= 0 ? "'" + value : value;
        boolean quote = text.indexOf(',') >= 0 || text.indexOf('"') >= 0
                || text.indexOf('\n') >= 0 || text.indexOf('\r') >= 0;
        return quote ? "\"" + text.replace("\"", "\"\"") + "\"" : text;
    }
}
