package com.syntaxtype.demo.features.lesson;

import com.syntaxtype.demo.features.lesson.entity.Score;
import com.syntaxtype.demo.features.lesson.service.SniperTiers;
import com.syntaxtype.demo.features.lesson.service.SniperTiers.Progress;
import com.syntaxtype.demo.features.lesson.service.SniperTiers.Requirement;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The tier rules (SRS T2.2): 2 or more rounds at the current tier averaging
 * 90% keystroke accuracy and 30, 40 or 50 KPM move a student up to Tier 2, 3
 * or 4. Students never move down.
 */
@DisplayName("Syntax Sniper tiers")
class SniperTiersTest {

    private static Score round(Integer tier, int accuracy, Double kpm) {
        Score s = new Score();
        s.setChallengeType("SYNTAX_SAVER");
        s.setModeType("PRACTICE");
        s.setTier(tier);
        s.setAccuracy(accuracy);
        s.setKpm(kpm);
        return s;
    }

    private static List<Score> rounds(Score... rounds) {
        return new ArrayList<>(List.of(rounds));
    }

    @Test
    @DisplayName("everyone starts at Tier 1, needing 2 rounds at 90% and 30 KPM")
    void startsAtTierOne() {
        Progress p = SniperTiers.progress(List.of());

        assertThat(p.tier()).isEqualTo(1);
        assertThat(p.topTier()).isEqualTo(4);
        assertThat(p.roundsAtTier()).isZero();
        assertThat(p.averageAccuracy()).isNull();
        assertThat(p.averageKpm()).isNull();
        assertThat(p.next()).isEqualTo(new Requirement(2, 2, 90, 30));
    }

    @Test
    @DisplayName("one good round isn't enough")
    void oneRoundIsNotEnough() {
        Progress p = SniperTiers.progress(rounds(round(1, 100, 80.0)));

        assertThat(p.tier()).isEqualTo(1);
        assertThat(p.roundsAtTier()).isEqualTo(1);
        assertThat(p.averageAccuracy()).isEqualTo(100.0);
        assertThat(p.averageKpm()).isEqualTo(80.0);
    }

    @Test
    @DisplayName("two rounds averaging exactly 90% and 30 KPM move up, and the count starts again")
    void movesUpAtTheThresholds() {
        Progress p = SniperTiers.progress(rounds(round(1, 85, 25.0), round(1, 95, 35.0)));

        assertThat(p.tier()).isEqualTo(2);
        assertThat(p.roundsAtTier()).isZero();
        assertThat(p.next()).isEqualTo(new Requirement(3, 2, 90, 40));
    }

    @Test
    @DisplayName("an average just under either threshold doesn't")
    void staysJustUnder() {
        assertThat(SniperTiers.progress(rounds(round(1, 90, 40.0), round(1, 89, 40.0))).tier()).isEqualTo(1);
        assertThat(SniperTiers.progress(rounds(round(1, 95, 30.0), round(1, 95, 29.8))).tier()).isEqualTo(1);
    }

    @Test
    @DisplayName("decides on the averages as shown, to one decimal")
    void decidesOnShownAverages() {
        // 89.9 / 3 = 29.97, under 30, but it shows as 30.0, so it moves up.
        assertThat(SniperTiers.progress(rounds(round(1, 95, 29.9), round(1, 95, 30.0), round(1, 95, 30.0))).tier())
                .isEqualTo(2);
    }

    @Test
    @DisplayName("averages every round at the tier, so a poor round needs good ones after it")
    void averagesEveryRoundAtTheTier() {
        Progress p = SniperTiers.progress(rounds(round(1, 60, 20.0), round(1, 100, 35.0)));
        assertThat(p.tier()).isEqualTo(1);
        assertThat(p.averageAccuracy()).isEqualTo(80.0);
        assertThat(p.averageKpm()).isEqualTo(27.5);

        assertThat(SniperTiers.progress(rounds(round(1, 60, 20.0), round(1, 100, 35.0),
                round(1, 100, 40.0), round(1, 100, 40.0))).tier()).isEqualTo(2);
    }

    @Test
    @DisplayName("rounds at another tier, or without a KPM, don't count")
    void onlyRoundsAtTheTierCount() {
        Progress p = SniperTiers.progress(rounds(
                round(3, 100, 90.0), round(3, 100, 90.0),
                round(null, 100, 90.0), round(1, 100, null), round(1, 100, 60.0)));

        assertThat(p.tier()).isEqualTo(1);
        assertThat(p.roundsAtTier()).isEqualTo(1);
    }

    @Test
    @DisplayName("a round saved at an old tier after moving up doesn't count at the new one")
    void staleTierDoesNotCount() {
        Progress p = SniperTiers.progress(rounds(round(1, 95, 35.0), round(1, 95, 35.0), round(1, 95, 45.0)));

        assertThat(p.tier()).isEqualTo(2);
        assertThat(p.roundsAtTier()).isZero();
    }

    @Test
    @DisplayName("climbs one tier at a time to Tier 4 and stops there")
    void climbsToTheTop() {
        Progress p = SniperTiers.progress(rounds(
                round(1, 95, 35.0), round(1, 95, 35.0),
                round(2, 95, 45.0), round(2, 95, 45.0),
                round(3, 95, 55.0), round(3, 95, 55.0),
                round(4, 100, 90.0), round(4, 100, 90.0)));

        assertThat(p.tier()).isEqualTo(4);
        assertThat(p.roundsAtTier()).isEqualTo(2);
        assertThat(p.next()).isNull();
    }

    @Test
    @DisplayName("never moves a student down")
    void neverMovesDown() {
        Progress p = SniperTiers.progress(rounds(
                round(1, 95, 35.0), round(1, 95, 35.0),
                round(2, 10, 5.0), round(2, 10, 5.0), round(2, 10, 5.0)));

        assertThat(p.tier()).isEqualTo(2);
        assertThat(p.roundsAtTier()).isEqualTo(3);
    }

    @Test
    @DisplayName("stores a tier only for Syntax Sniper Practice, and only 1 to 4")
    void acceptedTier() {
        assertThat(SniperTiers.acceptedTier("SYNTAX_SAVER", "PRACTICE", 3)).isEqualTo(3);
        assertThat(SniperTiers.acceptedTier("SYNTAX_SAVER", "PRACTICE", 0)).isNull();
        assertThat(SniperTiers.acceptedTier("SYNTAX_SAVER", "PRACTICE", 5)).isNull();
        assertThat(SniperTiers.acceptedTier("SYNTAX_SAVER", "PRACTICE", null)).isNull();
        assertThat(SniperTiers.acceptedTier("SYNTAX_SAVER", "PRE_TEST", 2)).isNull();
        assertThat(SniperTiers.acceptedTier("SYNTAX_SAVER", null, 2)).isNull();
        assertThat(SniperTiers.acceptedTier("BUG_SMASHER", "PRACTICE", 2)).isNull();
    }
}
