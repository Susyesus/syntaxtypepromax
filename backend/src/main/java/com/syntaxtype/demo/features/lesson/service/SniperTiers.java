package com.syntaxtype.demo.features.lesson.service;

import com.syntaxtype.demo.features.lesson.entity.Score;
import com.syntaxtype.demo.features.lesson.repository.ScoreRepository;
import com.syntaxtype.demo.features.user.entity.User;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Map;

/**
 * Syntax Sniper's Practice tiers (SRS T2.2).
 *
 * Practice plays the drills of the student's tier, 1 to 4, easiest first
 * (frontend features/syntax-sniper/data/sniperTiers.js). A student moves up a
 * tier when their rounds at the current tier, at least ROUNDS_TO_MOVE_UP of
 * them, average ACCURACY_TO_MOVE_UP keystroke accuracy and the next tier's
 * KPM. Students never move down.
 *
 * The tier isn't stored on its own: it is worked out from the student's saved
 * Practice rounds, oldest first, so it can never disagree with them. Each round
 * stores the tier its drills came from. A round counts only at the tier the
 * student was at when it was saved, so a stale tab still playing an old tier,
 * or a request claiming a higher one, can't move anyone up. Rounds without a
 * KPM, such as those saved before December 2026, don't count.
 *
 * These numbers are starting values. Changing one changes every student's
 * tier from their saved rounds, the next time it is worked out.
 */
@Service
public class SniperTiers {

    public static final int FIRST_TIER = 1;
    public static final int TOP_TIER = 4;
    public static final int ROUNDS_TO_MOVE_UP = 2;
    public static final int ACCURACY_TO_MOVE_UP = 90;

    /** The average KPM a student's rounds need to reach each tier above the first. */
    private static final Map<Integer, Integer> KPM_TO_REACH = Map.of(2, 30, 3, 40, 4, 50);

    private static final String SNIPER = "SYNTAX_SAVER";
    private static final String PRACTICE = "PRACTICE";

    /** What a student needs to reach a tier. */
    public record Requirement(int tier, int rounds, int accuracy, int kpm) {
    }

    /**
     * Where a student stands: their tier, their rounds at it so far and those
     * rounds' averages (null with no rounds), and what the next tier needs
     * (null at the top tier).
     */
    public record Progress(int tier, int topTier, int roundsAtTier,
                           Double averageAccuracy, Double averageKpm, Requirement next) {
    }

    private final ScoreRepository scoreRepository;

    public SniperTiers(ScoreRepository scoreRepository) {
        this.scoreRepository = scoreRepository;
    }

    /** The student's saved Syntax Sniper Practice rounds, oldest first. */
    public List<Score> roundsOf(User user) {
        return scoreRepository.findStudySessions(user, List.of(SNIPER)).stream()
                .filter(s -> PRACTICE.equals(s.getModeType()))
                .toList();
    }

    public Progress progressOf(User user) {
        return progress(roundsOf(user));
    }

    /** Works out the tier from Practice rounds, oldest first. */
    public static Progress progress(List<Score> roundsOldestFirst) {
        int tier = FIRST_TIER;
        int rounds = 0;
        long accuracySum = 0;
        double kpmSum = 0;
        for (Score round : roundsOldestFirst) {
            if (!countsAt(round, tier)) continue;
            rounds++;
            accuracySum += round.getAccuracy();
            kpmSum += round.getKpm();
            if (tier < TOP_TIER && movesUp(rounds, average(accuracySum, rounds), average(kpmSum, rounds), tier + 1)) {
                tier++;
                rounds = 0;
                accuracySum = 0;
                kpmSum = 0;
            }
        }
        return new Progress(tier, TOP_TIER, rounds,
                rounds == 0 ? null : average(accuracySum, rounds),
                rounds == 0 ? null : average(kpmSum, rounds),
                tier < TOP_TIER ? requirementFor(tier + 1) : null);
    }

    /** The tier to store with a session: only for Syntax Sniper Practice, and only 1 to 4. */
    public static Integer acceptedTier(String challengeType, String modeType, Integer tier) {
        if (!isSniperPractice(challengeType, modeType) || tier == null) return null;
        return tier >= FIRST_TIER && tier <= TOP_TIER ? tier : null;
    }

    public static boolean isSniperPractice(String challengeType, String modeType) {
        return SNIPER.equals(challengeType) && PRACTICE.equals(modeType);
    }

    static Requirement requirementFor(int tier) {
        return new Requirement(tier, ROUNDS_TO_MOVE_UP, ACCURACY_TO_MOVE_UP, KPM_TO_REACH.get(tier));
    }

    private static boolean countsAt(Score round, int tier) {
        return round.getTier() != null && round.getTier() == tier && round.getKpm() != null;
    }

    // Decided on the averages as shown, to one decimal, so a student shown
    // 90.0% has 90%.
    private static boolean movesUp(int rounds, double accuracy, double kpm, int nextTier) {
        Requirement need = requirementFor(nextTier);
        return rounds >= need.rounds() && accuracy >= need.accuracy() && kpm >= need.kpm();
    }

    private static double average(double sum, int count) {
        return Math.round(sum / count * 10) / 10.0;
    }
}
