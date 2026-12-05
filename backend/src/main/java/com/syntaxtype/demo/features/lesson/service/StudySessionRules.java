package com.syntaxtype.demo.features.lesson.service;

import com.syntaxtype.demo.core.enums.Category;
import com.syntaxtype.demo.core.enums.Role;
import com.syntaxtype.demo.features.lesson.entity.Score;
import com.syntaxtype.demo.features.lesson.repository.ScoreRepository;
import com.syntaxtype.demo.features.statistics.dto.ScoreSubmissionRequest;
import com.syntaxtype.demo.features.user.entity.User;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;

/**
 * The study's rules for a Pre-Test, Practice or Post-Test session, checked
 * before it is saved (SDD: the server checks the order and the numbers).
 *
 * The games enforce the order in the browser (frontend shared/assessment/
 * modes.js), but the server used to save whatever it was sent, so a stale tab,
 * a second device or a hand-made request could store a Post-Test with no
 * Pre-Test, or counts that no game produces. The order rules here are the ones
 * in modes.js: when one changes, the other must too.
 *
 * Teachers and admins are not held to the order. They replay the tests to try
 * them, after resetting their own attempts in the mode picker, and the study
 * reads students' rows. Their numbers are still checked.
 *
 * Callers must hold the account's row lock (UserRepository.findByIdForUpdate),
 * so two submissions from one account cannot both pass the same check.
 */
@Service
public class StudySessionRules {

    /** Practice rounds after the Pre-Test that unlock the Post-Test (modes.js REQUIRED_PRACTICE_ROUNDS). */
    public static final int REQUIRED_PRACTICE_ROUNDS = 10;

    public enum Mode { PRE_TEST, PRACTICE, POST_TEST }

    /** What to store for an accepted submission: its mode, and its session number. Both null for a play without a mode. */
    public record Admission(String modeType, Integer sessionNo) {
        static final Admission NO_MODE = new Admission(null, null);
    }

    /**
     * The labels each study game's sessions are saved under, keyed by the game.
     * Bug Smasher saved FALLING_WORDS until December 2026, and a student's
     * attempts under either label are the same game's (modes.js CHALLENGE_TYPES).
     */
    private static final Map<Category, List<String>> SAVED_AS = Map.of(
            Category.SYNTAX_SAVER, List.of("SYNTAX_SAVER"),
            Category.CODE_CHALLENGES, List.of("CODE_CHALLENGES"),
            Category.BUG_SMASHER, List.of("BUG_SMASHER", "FALLING_WORDS"));

    private final ScoreRepository scoreRepository;

    public StudySessionRules(ScoreRepository scoreRepository) {
        this.scoreRepository = scoreRepository;
    }

    /**
     * Checks a submission and returns what to store with it.
     *
     * A play without a mode (the other games, class challenges) is not a study
     * session and passes unchecked, as before. Throws 400 for a mode, game or
     * number that cannot happen, and 409 when a student's session is out of
     * order.
     */
    public Admission admit(User user, Category category, ScoreSubmissionRequest request) {
        if (request.getModeType() == null) return Admission.NO_MODE;

        Mode mode = parseMode(request.getModeType());
        Category game = studyGame(category);
        checkNumbers(request);

        List<Score> sessions = scoreRepository.findStudySessions(user, SAVED_AS.get(game));
        if (!isStaff(user)) checkOrder(sessions, mode);

        long sameMode = sessions.stream().filter(s -> mode.name().equals(s.getModeType())).count();
        return new Admission(mode.name(), Math.toIntExact(sameMode + 1));
    }

    /**
     * Refuses to start a round the order rules would refuse to save, so a
     * student isn't sent through a whole test only to have it turned away.
     * Teachers and admins aren't held to the order, as in admit().
     */
    public void checkCanStart(User user, Category category, Mode mode) {
        if (isStaff(user)) return;
        checkOrder(scoreRepository.findStudySessions(user, SAVED_AS.get(studyGame(category))), mode);
    }

    public static Mode parseMode(String modeType) {
        if (modeType == null) throw badRequest("Choose a mode: PRE_TEST, PRACTICE or POST_TEST.");
        try {
            return Mode.valueOf(modeType.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw badRequest("Unknown mode. Use PRE_TEST, PRACTICE or POST_TEST.");
        }
    }

    static Category studyGame(Category category) {
        Category game = category == Category.FALLING_WORDS ? Category.BUG_SMASHER : category;
        if (!SAVED_AS.containsKey(game)) {
            throw badRequest("Only Syntax Sniper, Translation Terminal and Falling Code have "
                    + "Pre-Test, Practice and Post-Test sessions.");
        }
        return game;
    }

    /**
     * The numbers every study game sends (frontend shared/assessment/
     * sessionCounts.js): counts in one unit, where correct plus errors is the
     * total, and a time of at least 1 second. Missing fields read the way the
     * controller stores them.
     */
    static void checkNumbers(ScoreSubmissionRequest r) {
        int score = Optional.ofNullable(r.getScore()).orElse(0);
        int accuracy = Optional.ofNullable(r.getAccuracy()).orElse(100);
        int wpm = Optional.ofNullable(r.getWpm()).orElse(0);
        int correct = Optional.ofNullable(r.getCorrectCount()).orElse(0);
        int errors = Optional.ofNullable(r.getErrorCount()).orElse(0);
        int total = Optional.ofNullable(r.getTotalCount()).orElse(0);
        int seconds = Optional.ofNullable(r.getTimeSpent()).orElse(0);

        if (score < 0) throw badRequest("The score can't be negative.");
        if (accuracy < 0 || accuracy > 100) throw badRequest("Accuracy must be from 0 to 100.");
        if (wpm < 0) throw badRequest("WPM can't be negative.");
        if (correct < 0 || errors < 0 || total < 0) throw badRequest("Counts can't be negative.");
        if ((long) correct + errors != total) {
            throw badRequest("Correct plus errors must equal the total.");
        }
        if (seconds < 1) throw badRequest("A played session takes at least 1 second.");
        if (r.getFocusLosses() != null && r.getFocusLosses() < 0) {
            throw badRequest("Focus losses can't be negative.");
        }
    }

    /**
     * The study order for one game (modes.js getLockReason):
     *   1. Pre-Test, once. Practice and the Post-Test wait for it.
     *   2. REQUIRED_PRACTICE_ROUNDS Practice rounds after the Pre-Test.
     *   3. Post-Test, once. Practice pauses until it is taken, so every
     *      student reaches it with the same amount of practice.
     *   4. After the Post-Test, Practice is unlimited.
     * Only Practice saved after the first Pre-Test counts toward step 2.
     */
    static void checkOrder(List<Score> sessionsInSaveOrder, Mode mode) {
        Long firstPreTest = sessionsInSaveOrder.stream()
                .filter(s -> Mode.PRE_TEST.name().equals(s.getModeType()))
                .map(Score::getId)
                .findFirst()
                .orElse(null);
        boolean postTestTaken = sessionsInSaveOrder.stream()
                .anyMatch(s -> Mode.POST_TEST.name().equals(s.getModeType()));
        long practiceAfterPreTest = firstPreTest == null ? 0 : sessionsInSaveOrder.stream()
                .filter(s -> Mode.PRACTICE.name().equals(s.getModeType()) && s.getId() > firstPreTest)
                .count();

        switch (mode) {
            case PRE_TEST -> {
                if (firstPreTest != null) throw conflict("You have already taken this game's Pre-Test.");
            }
            case PRACTICE -> {
                if (firstPreTest == null) throw conflict("Take this game's Pre-Test before Practice.");
                if (!postTestTaken && practiceAfterPreTest >= REQUIRED_PRACTICE_ROUNDS) {
                    throw conflict("You have finished the " + REQUIRED_PRACTICE_ROUNDS
                            + " practice rounds. Take the Post-Test next.");
                }
            }
            case POST_TEST -> {
                if (firstPreTest == null) throw conflict("Take this game's Pre-Test first.");
                if (postTestTaken) throw conflict("You have already taken this game's Post-Test.");
                if (practiceAfterPreTest < REQUIRED_PRACTICE_ROUNDS) {
                    throw conflict("Finish the " + REQUIRED_PRACTICE_ROUNDS
                            + " practice rounds before the Post-Test.");
                }
            }
        }
    }

    private static boolean isStaff(User user) {
        return user.getUserRole() == Role.TEACHER || user.getUserRole() == Role.ADMIN;
    }

    private static ResponseStatusException badRequest(String reason) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, reason);
    }

    private static ResponseStatusException conflict(String reason) {
        return new ResponseStatusException(HttpStatus.CONFLICT, reason);
    }
}
