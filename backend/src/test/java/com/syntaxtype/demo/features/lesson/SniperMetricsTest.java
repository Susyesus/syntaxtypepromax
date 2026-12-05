package com.syntaxtype.demo.features.lesson;

import com.syntaxtype.demo.features.lesson.entity.DrillAttempt;
import com.syntaxtype.demo.features.lesson.service.SniperMetrics;
import com.syntaxtype.demo.features.lesson.service.SniperMetrics.Figures;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Syntax Sniper's figures (SDD 3.1.3). The frontend's sniperMetrics.test.js
 * checks the same drills against the same numbers, so the results screen and
 * the exports agree.
 */
@DisplayName("Syntax Sniper metrics")
class SniperMetricsTest {

    private static DrillAttempt drill(Integer blanks, Integer hits, int misses, int timeMs) {
        DrillAttempt d = new DrillAttempt();
        d.setBlanks(blanks);
        d.setHits(hits);
        d.setMisses(misses);
        d.setTimeMs(timeMs);
        return d;
    }

    @Test
    @DisplayName("a wrong key adds half a second to the completion time")
    void drillFigures() {
        Figures f = SniperMetrics.ofDrill(drill(4, 4, 2, 9_000));

        assertThat(f.completionMs()).isEqualTo(10_000);
        assertThat(f.keystrokes()).isEqualTo(6);
        assertThat(f.kpm()).isEqualTo(36.0);
        assertThat(f.timePerBlankMs()).isEqualTo(2_500);
        assertThat(f.accuracy()).isEqualTo(67);
    }

    @Test
    @DisplayName("a drill with no keys pressed has 0 KPM and 0% accuracy")
    void noKeys() {
        Figures f = SniperMetrics.ofDrill(drill(3, 0, 0, 25_000));

        assertThat(f.kpm()).isEqualTo(0.0);
        assertThat(f.accuracy()).isZero();
        assertThat(f.timePerBlankMs()).isEqualTo(8_333);
    }

    @Test
    @DisplayName("time per blank rounds to the nearest millisecond")
    void timePerBlankRounds() {
        assertThat(SniperMetrics.ofDrill(drill(3, 3, 2, 4_000)).timePerBlankMs()).isEqualTo(1_667);
    }

    @Test
    @DisplayName("a session uses the sums over its drills")
    void sessionFigures() {
        Figures f = SniperMetrics.ofSession(List.of(drill(4, 4, 2, 9_000), drill(3, 1, 1, 24_500)));

        assertThat(f.completionMs()).isEqualTo(35_000);
        assertThat(f.keystrokes()).isEqualTo(8);
        assertThat(f.kpm()).isEqualTo(13.7);
        assertThat(f.timePerBlankMs()).isEqualTo(5_000);
        assertThat(f.accuracy()).isEqualTo(63);
    }

    @Test
    @DisplayName("rows without blanks or hits have no figures, and neither does their session")
    void missingCounts() {
        assertThat(SniperMetrics.ofDrill(drill(null, null, 1, 3_000))).isNull();
        assertThat(SniperMetrics.ofDrill(drill(3, null, 1, 3_000))).isNull();
        assertThat(SniperMetrics.ofSession(List.of(drill(4, 4, 0, 3_000), drill(null, null, 0, 3_000)))).isNull();
        assertThat(SniperMetrics.ofSession(List.of())).isNull();
    }

    @Test
    @DisplayName("no time gives no KPM, and no blanks no time per blank")
    void nothingToDivideBy() {
        Figures noTime = SniperMetrics.ofDrill(drill(2, 0, 0, 0));
        Figures noBlanks = SniperMetrics.ofDrill(drill(0, 0, 0, 4_000));

        assertThat(noTime.kpm()).isNull();
        assertThat(noBlanks.timePerBlankMs()).isNull();
    }
}
